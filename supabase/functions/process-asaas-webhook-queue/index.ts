import {
  cardState,
  needsCardReview,
  type CardPayment,
} from "../_shared/annual-card.ts";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { jsonResponse } from "../_shared/http.ts";
import {
  classifyAsaasEvent,
  deriveSubscriptionTransition,
  findNextUnpaidPaymentDueDate,
  isPaidAsaasPaymentStatus,
  isOverdueIntroInvoice,
  parseAsaasDate,
  toMinorUnits,
} from "../_shared/asaas-billing.ts";
type AdminClient = SupabaseClient;
const ASAAS_USER_AGENT = "NEKA-LegalTech/0.7.0";
const MAX_ATTEMPTS = 12;
const RETRY_DELAYS_SECONDS = [60, 300, 900, 3600, 14400, 43200];
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface QueuedBillingEvent {
  id: string;
  provider_event_id: string;
  event_type: string;
  provider_resource_id: string | null;
  provider_subscription_id: string | null;
  provider_payment_id: string | null;
  external_reference: string | null;
  provider_customer_id: string | null;
  attempts: number;
}

interface LocalSubscription {
  card_parts: number | null;
  card_first_id: string | null;
  card_group_id: string | null;
  id: string;
  organization_id: string;
  provider_customer_id: string | null;
  provider_subscription_id: string | null;
  status: string;
  plan_code: string;
  amount_minor: number | string | null;
  renewal_amount_minor: number | string | null;
  offer_code: string | null;
  intro_price_applied_at: string | null;
  intro_payment_id: string | null;
  current_period_start: string | null;
  current_period_end: string | null;
}

interface AsaasSubscription {
  id: string;
  customer?: string;
  status?: string;
  nextDueDate?: string;
}

interface AsaasPayment extends CardPayment {
  id: string;
  customer: string;
  subscription?: string | null;
  externalReference?: string | null;
  status: string;
  value: number;
  netValue?: number | null;
  originalValue?: number | null;
  billingType?: string | null;
  dueDate?: string | null;
  paymentDate?: string | null;
  clientPaymentDate?: string | null;
  chargeback?: { status?: string | null } | null;
}

function requiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Configuração ausente no servidor: ${name}`);
  return value;
}

function constantTimeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

function asaasBaseUrl(): string {
  const environment = Deno.env.get("ASAAS_ENVIRONMENT")?.trim() ?? "sandbox";
  if (environment === "sandbox") return "https://api-sandbox.asaas.com/v3";
  if (environment === "production") return "https://api.asaas.com/v3";
  throw new Error("ASAAS_ENVIRONMENT deve ser sandbox ou production.");
}

async function asaasRequest<T>(
  path: string,
  method: "GET" | "PUT" | "DELETE",
  body?: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(`${asaasBaseUrl()}${path}`, {
    method,
    headers: {
      access_token: requiredEnv("ASAAS_API_KEY"),
      "User-Agent": ASAAS_USER_AGENT,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const responseBody: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Falha na operação Asaas (${method}, ${response.status}).`);
  }
  if (method === "DELETE") return responseBody as T;
  if (
    typeof responseBody !== "object" ||
    responseBody === null ||
    Array.isArray(responseBody)
  ) {
    throw new Error("Resposta inválida recebida do Asaas.");
  }
  return responseBody as T;
}

async function asaasGet<T>(path: string): Promise<T> {
  return await asaasRequest<T>(path, "GET");
}

async function updateAsaasSubscriptionValue(
  subscriptionId: string,
  amountMinor: number,
): Promise<void> {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error("Preço de renovação inválido.");
  }
  await asaasRequest(
    `/subscriptions/${encodeURIComponent(subscriptionId)}`,
    "PUT",
    { value: Number((amountMinor / 100).toFixed(2)) },
  );
}

async function deleteAsaasSubscription(subscriptionId: string): Promise<void> {
  try {
    await asaasRequest(
      `/subscriptions/${encodeURIComponent(subscriptionId)}`,
      "DELETE",
    );
  } catch (error) {
    // A previous cleanup attempt may already have removed the remote subscription.
    if (error instanceof Error && error.message.includes("404")) return;
    throw error;
  }
}

async function findAsaasSubscriptionsByExternalReference(
  externalReference: string,
): Promise<Array<{ id: string }>> {
  const query = new URLSearchParams({
    externalReference,
    limit: "10",
    offset: "0",
  });
  const response = await asaasGet<{ data?: Array<{ id?: string }> }>(
    `/subscriptions?${query.toString()}`,
  );
  return (response.data ?? []).filter(
    (subscription): subscription is { id: string } =>
      typeof subscription.id === "string" && subscription.id.length > 0,
  );
}

async function getAsaasSubscriptionPayments(
  subscriptionId: string,
): Promise<Array<{ id: string; status: string; dueDate: string | null }>> {
  try {
    const response = await asaasGet<{
      data?: Array<{ id?: string; status?: string; dueDate?: string | null }>;
    }>(
      `/subscriptions/${encodeURIComponent(subscriptionId)}/payments?offset=0&limit=100`,
    );
    return (response.data ?? [])
      .filter(
        (
          payment,
        ): payment is {
          id: string;
          status: string;
          dueDate?: string | null;
        } =>
          typeof payment.id === "string" && typeof payment.status === "string",
      )
      .map((payment) => ({
        id: payment.id,
        status: payment.status,
        dueDate: payment.dueDate ?? null,
      }));
  } catch (error) {
    // A previous cleanup can already have removed the subscription and its invoices.
    if (error instanceof Error && error.message.includes("404")) return [];
    throw error;
  }
}

async function getAsaasSubscription(id: string): Promise<AsaasSubscription> {
  const result = await asaasGet<AsaasSubscription>(
    `/subscriptions/${encodeURIComponent(id)}`,
  );
  if (typeof result.id !== "string" || !result.id) {
    throw new Error("Resposta inválida ao consultar assinatura no Asaas.");
  }
  return result;
}

async function getAsaasPayment(id: string): Promise<AsaasPayment> {
  const result = await asaasGet<AsaasPayment>(
    `/payments/${encodeURIComponent(id)}`,
  );
  if (
    result.id !== id ||
    typeof result.customer !== "string" ||
    typeof result.status !== "string" ||
    typeof result.value !== "number" ||
    !Number.isFinite(result.value) ||
    result.value < 0
  ) {
    throw new Error("Resposta inválida ao consultar cobrança no Asaas.");
  }
  return result;
}

function retryAt(attempts: number): string | null {
  if (attempts >= MAX_ATTEMPTS) return null;
  const delayIndex = Math.min(
    Math.max(attempts - 1, 0),
    RETRY_DELAYS_SECONDS.length - 1,
  );
  const delaySeconds = RETRY_DELAYS_SECONDS[delayIndex] ?? 43200;
  return new Date(Date.now() + delaySeconds * 1000).toISOString();
}

async function markEvent(
  admin: AdminClient,
  eventId: string,
  status: "processed" | "ignored",
): Promise<void> {
  const { error } = await admin
    .from("billing_webhook_events")
    .update({
      status,
      processed_at: new Date().toISOString(),
      last_error: null,
      locked_at: null,
      next_attempt_at: null,
    })
    .eq("id", eventId);
  if (error) throw new Error("Não foi possível concluir o evento na fila.");
}

async function markFailed(
  admin: AdminClient,
  event: QueuedBillingEvent,
  error: unknown,
): Promise<void> {
  const message =
    error instanceof Error
      ? error.message.slice(0, 1000)
      : "Falha desconhecida no processamento.";
  const { error: updateError } = await admin
    .from("billing_webhook_events")
    .update({
      status: "failed",
      last_error: message,
      locked_at: null,
      next_attempt_at: retryAt(event.attempts),
    })
    .eq("id", event.id);
  if (updateError) {
    console.error(
      "Could not mark Asaas event as failed",
      event.provider_event_id,
      updateError.message,
    );
  }
}

async function findLocalSubscription(
  admin: AdminClient,
  providerSubscriptionId: string | null,
  externalReference: string | null,
): Promise<LocalSubscription | null> {
  const select =
    "id, organization_id, provider_customer_id, provider_subscription_id, status, plan_code, amount_minor, renewal_amount_minor, offer_code, intro_price_applied_at, intro_payment_id, current_period_start, current_period_end,card_parts,card_first_id,card_group_id";

  if (providerSubscriptionId) {
    const { data, error } = await admin
      .from("billing_subscriptions")
      .select(select)
      .eq("provider", "asaas")
      .eq("provider_subscription_id", providerSubscriptionId)
      .maybeSingle();
    if (error)
      throw new Error("Falha ao localizar assinatura pelo ID do Asaas.");
    if (data) return data as LocalSubscription;
  }

  if (externalReference && UUID_PATTERN.test(externalReference)) {
    const { data, error } = await admin
      .from("billing_subscriptions")
      .select(select)
      .eq("provider", "asaas")
      .eq("id", externalReference)
      .maybeSingle();
    if (error)
      throw new Error("Falha ao localizar assinatura pela referência interna.");
    if (data) return data as LocalSubscription;
  }

  return null;
}

async function verifyCustomerMapping(
  admin: AdminClient,
  localSubscription: LocalSubscription,
  remoteCustomerId: string,
  eventCustomerId: string | null,
): Promise<void> {
  if (
    localSubscription.provider_customer_id &&
    localSubscription.provider_customer_id !== remoteCustomerId
  ) {
    throw new Error(
      "O cliente Asaas da assinatura não corresponde ao cadastro local.",
    );
  }
  if (eventCustomerId && eventCustomerId !== remoteCustomerId) {
    throw new Error(
      "O cliente informado no evento não corresponde à assinatura remota.",
    );
  }

  const { data, error } = await admin
    .from("billing_customers")
    .select("provider_customer_id")
    .eq("organization_id", localSubscription.organization_id)
    .maybeSingle();
  if (error)
    throw new Error("Não foi possível validar o cliente Asaas do escritório.");
  if (!data || data.provider_customer_id !== remoteCustomerId) {
    throw new Error(
      "O cliente Asaas não corresponde ao mapeamento do escritório.",
    );
  }
}

async function storePayment(
  admin: AdminClient,
  event: QueuedBillingEvent,
  localSubscription: LocalSubscription,
  payment: AsaasPayment,
): Promise<void> {
  const amountMinor = toMinorUnits(payment.value);
  if (amountMinor === null) {
    throw new Error("O valor da cobrança retornado pelo Asaas é inválido.");
  }
  const originalAmountMinor =
    payment.originalValue == null ? null : toMinorUnits(payment.originalValue);
  if (payment.originalValue != null && originalAmountMinor === null) {
    throw new Error(
      "O valor original da cobrança retornado pelo Asaas é inválido.",
    );
  }
  const initialAmountMinor =
    localSubscription.amount_minor === null
      ? null
      : Number(localSubscription.amount_minor);
  const renewalAmountMinor =
    localSubscription.renewal_amount_minor === null
      ? null
      : Number(localSubscription.renewal_amount_minor);
  const isIntroPayment = localSubscription.intro_payment_id === payment.id;
  const expectedMinor =
    localSubscription.intro_price_applied_at && !isIntroPayment
      ? (renewalAmountMinor ?? initialAmountMinor)
      : initialAmountMinor;
  const referenceMinor = originalAmountMinor ?? amountMinor;
  if (expectedMinor !== null && referenceMinor < expectedMinor) {
    throw new Error(
      "O valor original da cobrança é inferior ao preço contratado; acesso não será liberado.",
    );
  }

  const netAmountMinor =
    payment.netValue == null ? null : toMinorUnits(payment.netValue);
  if (payment.netValue != null && netAmountMinor === null) {
    throw new Error("O valor líquido retornado pelo Asaas é inválido.");
  }

  const { error } = await admin.from("billing_payments").upsert(
    {
      organization_id: localSubscription.organization_id,
      billing_subscription_id: localSubscription.id,
      provider: "asaas",
      provider_payment_id: payment.id,
      provider_customer_id: payment.customer,
      status: payment.status,
      billing_type: payment.billingType ?? null,
      amount_minor: amountMinor,
      net_amount_minor: netAmountMinor,
      original_amount_minor: originalAmountMinor,
      due_date: parseAsaasDate(payment.dueDate),
      payment_date: parseAsaasDate(
        payment.paymentDate ?? payment.clientPaymentDate,
      ),
      last_event_type: event.event_type,
      chargeback_status: payment.chargeback?.status ?? null,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "provider,provider_payment_id" },
  );
  if (error)
    throw new Error("Não foi possível salvar o histórico da cobrança.");
}

async function processPaymentEvent(
  admin: AdminClient,
  event: QueuedBillingEvent,
): Promise<"processed" | "ignored"> {
  if (!event.provider_payment_id) {
    throw new Error("Evento de cobrança sem identificador de pagamento.");
  }

  let payment: AsaasPayment;
  try {
    payment = await getAsaasPayment(event.provider_payment_id);
  } catch (error) {
    if (
      event.event_type === "PAYMENT_DELETED" &&
      error instanceof Error &&
      error.message.includes("404")
    ) {
      return "ignored";
    }
    throw error;
  }
  if (
    event.provider_subscription_id &&
    payment.subscription &&
    event.provider_subscription_id !== payment.subscription
  ) {
    throw new Error(
      "A cobrança pertence a uma assinatura diferente da informada no evento.",
    );
  }
  if (
    event.provider_customer_id &&
    event.provider_customer_id !== payment.customer
  ) {
    throw new Error(
      "O cliente da cobrança difere do cliente registrado no evento.",
    );
  }
  if (
    event.external_reference &&
    payment.externalReference &&
    UUID_PATTERN.test(event.external_reference) &&
    UUID_PATTERN.test(payment.externalReference) &&
    event.external_reference !== payment.externalReference
  ) {
    throw new Error(
      "A referência externa da cobrança diverge do evento persistido.",
    );
  }

  const externalReference =
    event.external_reference ?? payment.externalReference ?? null;
  const providerSubscriptionId =
    payment.subscription ?? event.provider_subscription_id;
  const localSubscription = await findLocalSubscription(
    admin,
    providerSubscriptionId,
    externalReference,
  );

  // The Asaas account may later receive unrelated one-off payments. They are
  // not NEKA subscription invoices and must not create billing access.
  if (!localSubscription) {
    if (
      providerSubscriptionId ||
      (externalReference && UUID_PATTERN.test(externalReference))
    ) {
      throw new Error(
        `Assinatura NEKA não encontrada para o pagamento ${payment.id}; evento mantido para reconciliação.`,
      );
    }
    return "ignored";
  }
  if (
    localSubscription.status === "canceled" &&
    event.event_type === "PAYMENT_DELETED"
  ) {
    return "ignored";
  }

  if (localSubscription.card_parts !== null) {
    const b = localSubscription;
    if (
      providerSubscriptionId ||
      payment.subscription ||
      !b.card_first_id ||
      !b.provider_customer_id ||
      payment.id !== event.provider_payment_id ||
      payment.externalReference !== b.id ||
      !b.amount_minor ||
      (payment.installment ?? null) !== b.card_group_id
    )
      throw Error("Vínculo da fatura em conferência.");
    await verifyCustomerMapping(
      admin,
      b,
      payment.customer,
      event.provider_customer_id,
    );
    async function reconcile(state: "paid" | "pending" | "review") {
      const { error } = await admin.rpc("apply_annual_card", {
        p_id: b.id,
        p_first: b.card_first_id,
        p_state: state,
      });
      if (error) throw Error("Falha ao conciliar o ano pago.");
    }
    // An installment may already have disappeared from the group response.
    // Only use a verified Asaas payment linked to this order and customer.
    const held =
      needsCardReview(payment) &&
      payment.billingType === "CREDIT_CARD" &&
      (b.card_group_id !== null || payment.id === b.card_first_id);
    if (held) await reconcile("review");
    const group = b.card_group_id
      ? await asaasGet<{ data: AsaasPayment[]; hasMore: boolean }>(
          "/installments/" +
            encodeURIComponent(b.card_group_id) +
            "/payments?limit=100",
        )
      : { data: [payment], hasMore: false };
    if (group.hasMore) throw Error("Lote truncado");
    const state = cardState({
      payments: group.data,
      order: b.id,
      customer: b.provider_customer_id,
      group: b.card_group_id,
      first: b.card_first_id,
      eventPayment: payment.id,
      count: localSubscription.card_parts,
      cents: Number(b.amount_minor),
    });
    if (!held && state === "review") await reconcile("review");
    const current = group.data.find((x) => x.id === payment.id)!;
    if (current.status !== payment.status || current.value !== payment.value)
      throw Error("Aguarde a sincronização do Asaas");
    await storePayment(
      admin,
      event,
      {
        ...b,
        amount_minor: toMinorUnits(current.value),
        intro_price_applied_at: null,
      },
      current,
    );
    if (!held && state !== "review") await reconcile(state);
    return "processed";
  }
  const subscriptionId =
    providerSubscriptionId ?? localSubscription.provider_subscription_id;
  if (!subscriptionId) {
    throw new Error(
      "Não foi possível identificar a assinatura Asaas vinculada à cobrança.",
    );
  }
  if (
    localSubscription.provider_subscription_id &&
    localSubscription.provider_subscription_id !== subscriptionId
  ) {
    throw new Error(
      "O ID da assinatura remota não corresponde ao vínculo local.",
    );
  }
  if (
    payment.externalReference &&
    UUID_PATTERN.test(payment.externalReference) &&
    payment.externalReference !== localSubscription.id
  ) {
    throw new Error(
      "A referência externa do pagamento não corresponde à assinatura NEKA.",
    );
  }

  const remoteSubscription = await getAsaasSubscription(subscriptionId);
  if (
    remoteSubscription.id !== subscriptionId ||
    !remoteSubscription.customer
  ) {
    throw new Error(
      "A assinatura retornada pelo Asaas não corresponde ao evento.",
    );
  }
  if (payment.subscription && payment.subscription !== remoteSubscription.id) {
    throw new Error(
      "A cobrança não pertence à assinatura consultada no Asaas.",
    );
  }
  if (payment.customer !== remoteSubscription.customer) {
    throw new Error(
      "O cliente da cobrança não corresponde ao cliente da assinatura.",
    );
  }

  await verifyCustomerMapping(
    admin,
    localSubscription,
    remoteSubscription.customer,
    event.provider_customer_id,
  );
  // Reconcile a previously issued invoice at its recorded amount without
  // accepting a discounted payment, renewing a period or creating an invoice.
  const b = localSubscription;
  const due = parseAsaasDate(payment.dueDate);
  if (
    b.offer_code === "monthly_launch" &&
    b.plan_code === "neka_monthly" &&
    b.intro_price_applied_at &&
    b.intro_payment_id &&
    b.intro_payment_id !== payment.id &&
    b.provider_subscription_id === payment.subscription &&
    b.provider_customer_id === payment.customer &&
    event.external_reference === b.id &&
    remoteSubscription.status === "ACTIVE" &&
    !payment.paymentDate &&
    !payment.clientPaymentDate &&
    !payment.chargeback &&
    !payment.deleted &&
    !payment.refunds?.length &&
    due &&
    b.current_period_end &&
    isOverdueIntroInvoice({
      event: event.event_type,
      status: payment.status,
      localStatus: b.status,
      due,
      end: b.current_period_end,
      initialMinor: Number(b.amount_minor),
      renewalMinor: Number(b.renewal_amount_minor),
      originalMinor: toMinorUnits(payment.originalValue ?? payment.value),
    })
  ) {
    const { data: invoice, error: invoiceError } = await admin
      .from("billing_payments")
      .update({
        status: "OVERDUE",
        last_event_type: event.event_type,
        updated_at: new Date().toISOString(),
      })
      .eq("provider", "asaas")
      .eq("provider_payment_id", payment.id)
      .eq("provider_customer_id", payment.customer)
      .eq("organization_id", b.organization_id)
      .eq("billing_subscription_id", b.id)
      .eq("due_date", due)
      .eq("amount_minor", Number(b.amount_minor))
      .lt("created_at", b.intro_price_applied_at)
      .is("payment_date", null)
      .is("chargeback_status", null)
      .in("status", ["PENDING", "OVERDUE"])
      .select("id")
      .maybeSingle();
    if (invoiceError || !invoice)
      throw Error("Fatura anterior à renovação não confirmada.");
    const { data: subscription, error: subError } = await admin
      .from("billing_subscriptions")
      .update({ status: "past_due", updated_at: new Date().toISOString() })
      .eq("id", b.id)
      .eq("organization_id", b.organization_id)
      .eq("provider_subscription_id", subscriptionId)
      .eq("current_period_end", b.current_period_end)
      .in("status", ["active", "past_due"])
      .select("id")
      .maybeSingle();
    if (subError || !subscription)
      throw Error("O ciclo mudou durante a conciliação do vencimento.");
    return "processed";
  }
  await storePayment(admin, event, localSubscription, payment);

  const isIntroOffer =
    localSubscription.offer_code === "monthly_launch" ||
    localSubscription.offer_code === "founder_annual";
  const isFirstPaymentConfirmation =
    ["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED"].includes(event.event_type) &&
    isPaidAsaasPaymentStatus(payment.status);
  const nextUnpaidPaymentDueDate = isFirstPaymentConfirmation
    ? findNextUnpaidPaymentDueDate(
        await getAsaasSubscriptionPayments(subscriptionId),
        payment.id,
        payment.paymentDate ?? payment.clientPaymentDate ?? null,
      )
    : null;
  const shouldApplyRenewalPrice =
    isIntroOffer &&
    !localSubscription.intro_price_applied_at &&
    isFirstPaymentConfirmation;
  let introPriceUpdate: Record<string, unknown> = {};
  if (shouldApplyRenewalPrice) {
    if (localSubscription.renewal_amount_minor === null) {
      throw new Error(
        "Preço de renovação não configurado para a oferta promocional.",
      );
    }
    await updateAsaasSubscriptionValue(
      remoteSubscription.id,
      Number(localSubscription.renewal_amount_minor),
    );
    const appliedAt = new Date().toISOString();
    introPriceUpdate = {
      intro_price_applied_at: appliedAt,
      intro_payment_id: payment.id,
    };
  }

  const transition = deriveSubscriptionTransition({
    eventType: event.event_type,
    eventKind: "payment",
    localStatus: localSubscription.status,
    currentPeriodStart: localSubscription.current_period_start,
    currentPeriodEnd: localSubscription.current_period_end,
    remoteSubscriptionStatus: remoteSubscription.status ?? null,
    remoteNextDueDate: remoteSubscription.nextDueDate ?? null,
    nextUnpaidPaymentDueDate,
    paymentStatus: payment.status,
    paymentChargebackStatus: payment.chargeback?.status ?? null,
    paymentDate: payment.paymentDate ?? payment.clientPaymentDate ?? null,
    paymentDueDate: payment.dueDate ?? null,
  });

  const update: Record<string, unknown> = {
    provider_subscription_id: remoteSubscription.id,
    provider_customer_id: remoteSubscription.customer,
    updated_at: new Date().toISOString(),
    ...transition,
    ...introPriceUpdate,
    ...(localSubscription.offer_code === "founder_annual" &&
    isFirstPaymentConfirmation
      ? { founder_slot_reserved_until: null }
      : {}),
  };
  const { error } = await admin
    .from("billing_subscriptions")
    .update(update)
    .eq("id", localSubscription.id);
  if (error) throw new Error("Não foi possível atualizar a assinatura NEKA.");

  return "processed";
}

async function processSubscriptionEvent(
  admin: AdminClient,
  event: QueuedBillingEvent,
): Promise<"processed" | "ignored"> {
  const localSubscription = await findLocalSubscription(
    admin,
    event.provider_subscription_id,
    event.external_reference,
  );
  if (!localSubscription) {
    throw new Error(
      `Assinatura NEKA não encontrada para o evento ${event.provider_event_id}; evento mantido para reconciliação.`,
    );
  }
  if (
    localSubscription.status === "canceled" &&
    event.event_type === "SUBSCRIPTION_DELETED"
  ) {
    return "ignored";
  }

  if (localSubscription.card_parts !== null) return "ignored";
  const subscriptionId =
    event.provider_subscription_id ??
    localSubscription.provider_subscription_id;
  if (!subscriptionId)
    throw new Error("Evento de assinatura sem ID Asaas válido.");

  const remote = await getAsaasSubscription(subscriptionId);
  if (remote.id !== subscriptionId || !remote.customer) {
    throw new Error(
      "A assinatura retornada pelo Asaas não corresponde ao evento.",
    );
  }
  await verifyCustomerMapping(
    admin,
    localSubscription,
    remote.customer,
    event.provider_customer_id,
  );

  const transition = deriveSubscriptionTransition({
    eventType: event.event_type,
    eventKind: "subscription",
    localStatus: localSubscription.status,
    currentPeriodStart: localSubscription.current_period_start,
    currentPeriodEnd: localSubscription.current_period_end,
    remoteSubscriptionStatus: remote.status ?? null,
    remoteNextDueDate: remote.nextDueDate ?? null,
  });
  const { error } = await admin
    .from("billing_subscriptions")
    .update({
      provider_subscription_id: remote.id,
      provider_customer_id: remote.customer,
      updated_at: new Date().toISOString(),
      ...transition,
    })
    .eq("id", localSubscription.id);
  if (error) throw new Error("Não foi possível atualizar a assinatura NEKA.");
  return "processed";
}

async function cleanupExpiredFounderReservations(
  admin: AdminClient,
): Promise<number> {
  const now = new Date().toISOString();
  const { data: expired, error } = await admin
    .from("billing_subscriptions")
    .select("id, provider_subscription_id")
    .eq("provider", "asaas")
    .eq("status", "pending")
    .eq("offer_code", "founder_annual")
    .is("card_parts", null)
    .not("founder_slot", "is", null)
    .lte("founder_slot_reserved_until", now)
    .is("intro_price_applied_at", null)
    .limit(10);
  if (error)
    throw new Error("Não foi possível consultar reservas fundador expiradas.");

  let released = 0;
  for (const reservation of expired ?? []) {
    try {
      const remoteSubscriptions = reservation.provider_subscription_id
        ? [{ id: reservation.provider_subscription_id }]
        : await findAsaasSubscriptionsByExternalReference(reservation.id);
      let hasPaidPayment = false;
      for (const remoteSubscription of remoteSubscriptions) {
        const payments = await getAsaasSubscriptionPayments(
          remoteSubscription.id,
        );
        if (
          payments.some((payment) => isPaidAsaasPaymentStatus(payment.status))
        ) {
          hasPaidPayment = true;
          break;
        }
      }
      if (hasPaidPayment) {
        // A payment may have arrived just as the reservation expired. Keep the slot
        // and let the durable payment webhook finish reconciliation.
        const { error: keepError } = await admin
          .from("billing_subscriptions")
          .update({
            founder_slot_reserved_until: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", reservation.id)
          .eq("status", "pending");
        if (keepError)
          throw new Error("Não foi possível preservar a vaga fundador paga.");
        continue;
      }
      // DELETE on an Asaas subscription also removes its pending/overdue invoices.
      for (const remoteSubscription of remoteSubscriptions) {
        await deleteAsaasSubscription(remoteSubscription.id);
      }

      const { error: releaseError } = await admin
        .from("billing_subscriptions")
        .update({
          status: "canceled",
          canceled_at: new Date().toISOString(),
          founder_slot: null,
          founder_slot_reserved_until: null,
          offer_code: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", reservation.id)
        .eq("status", "pending")
        .lte("founder_slot_reserved_until", now)
        .is("intro_price_applied_at", null);
      if (releaseError)
        throw new Error("Não foi possível liberar a vaga fundador expirada.");
      released += 1;
    } catch (error) {
      console.error(
        "Could not release expired NEKA founder reservation",
        reservation.id,
        error instanceof Error ? error.message : "Unknown error",
      );
    }
  }
  return released;
}

async function processEvent(
  admin: AdminClient,
  event: QueuedBillingEvent,
): Promise<"processed" | "ignored"> {
  const kind = classifyAsaasEvent(event.event_type);
  if (kind === "ignored") return "ignored";
  if (kind === "payment") return await processPaymentEvent(admin, event);
  return await processSubscriptionEvent(admin, event);
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return jsonResponse(request, { error: "Método não permitido." }, 405);
  }

  try {
    const expectedToken = requiredEnv("NEKA_BILLING_WORKER_TOKEN");
    if (
      expectedToken.length < 32 ||
      expectedToken.length > 255 ||
      /\s/.test(expectedToken)
    ) {
      throw new Error(
        "NEKA_BILLING_WORKER_TOKEN deve conter de 32 a 255 caracteres sem espaços.",
      );
    }
    const receivedToken =
      request.headers.get("x-neka-billing-worker-token") ?? "";
    if (!constantTimeEqual(receivedToken, expectedToken)) {
      return jsonResponse(request, { error: "Worker não autorizado." }, 401);
    }

    const admin = createClient(
      requiredEnv("SUPABASE_URL"),
      requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    const payload: unknown = await request.json().catch(() => ({}));
    const limitValue =
      typeof payload === "object" &&
      payload !== null &&
      typeof (payload as Record<string, unknown>).limit === "number"
        ? ((payload as Record<string, unknown>).limit as number)
        : 10;
    const limit = Math.max(1, Math.min(10, Math.floor(limitValue)));

    const { data, error } = await admin.rpc("claim_asaas_webhook_events", {
      p_limit: limit,
    });
    if (error) {
      console.error("Could not claim Asaas webhook queue", error.message);
      return jsonResponse(
        request,
        { error: "Não foi possível consultar a fila." },
        500,
      );
    }

    const events = (data ?? []) as QueuedBillingEvent[];
    let processed = 0;
    let ignored = 0;
    let failed = 0;

    for (const event of events) {
      try {
        const result = await processEvent(admin, event);
        await markEvent(admin, event.id, result);
        if (result === "ignored") ignored += 1;
        else processed += 1;
      } catch (error) {
        failed += 1;
        await markFailed(admin, event, error);
        console.error(
          "Asaas webhook event processing failed",
          event.provider_event_id,
          error instanceof Error ? error.message : "Unknown error",
        );
      }
    }

    let founderReservationsReleased = 0;
    try {
      founderReservationsReleased =
        await cleanupExpiredFounderReservations(admin);
    } catch (error) {
      console.error(
        "NEKA founder reservation cleanup failed",
        error instanceof Error ? error.message : "Unknown error",
      );
    }

    return jsonResponse(request, {
      success: true,
      claimed: events.length,
      processed,
      ignored,
      failed,
      founderReservationsReleased,
    });
  } catch (error) {
    console.error(
      "process-asaas-webhook-queue failed",
      error instanceof Error ? error.message : "Unknown error",
    );
    return jsonResponse(
      request,
      { error: "Falha ao executar a fila de cobrança." },
      500,
    );
  }
});
