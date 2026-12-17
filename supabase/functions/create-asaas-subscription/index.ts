import {
  cardEnvironment,
  cardLink,
  annualInvoice,
  type CardPayment,
} from "../_shared/annual-card.ts";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  jsonResponse,
  originIsAllowed,
  preflightResponse,
} from "../_shared/http.ts";

const ASAAS_USER_AGENT = "NEKA-LegalTech/0.6.0";
type BillingCycle = "monthly" | "annual";
type PlanCode = "monthly_launch" | "annual" | "founder_annual";

interface PlanConfiguration {
  planCode: string;
  cycle: BillingCycle;
  asaasCycle: "MONTHLY" | "YEARLY";
  introPriceMinor: number;
  renewalPriceMinor: number;
  offerCode: "monthly_launch" | "founder_annual" | null;
  description: string;
}

function requiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Configuração ausente no servidor: ${name}`);
  return value;
}

function mod11Digit(value: string, weights: number[]): number {
  const sum = [...value].reduce(
    (total, character, index) =>
      total + (character.charCodeAt(0) - 48) * weights[index],
    0,
  );
  const remainder = sum % 11;
  return remainder < 2 ? 0 : 11 - remainder;
}

function isValidCpf(document: string): boolean {
  if (!/^\d{11}$/.test(document) || /^(\d)\1{10}$/.test(document)) {
    return false;
  }

  const firstDigit = mod11Digit(
    document.slice(0, 9),
    [10, 9, 8, 7, 6, 5, 4, 3, 2],
  );
  const secondDigit = mod11Digit(
    document.slice(0, 10),
    [11, 10, 9, 8, 7, 6, 5, 4, 3, 2],
  );

  return (
    firstDigit === Number(document[9]) && secondDigit === Number(document[10])
  );
}

function isValidCnpj(document: string): boolean {
  if (
    !/^[A-Z0-9]{12}\d{2}$/.test(document) ||
    /^([A-Z0-9])\1{13}$/.test(document)
  ) {
    return false;
  }

  const firstDigit = mod11Digit(
    document.slice(0, 12),
    [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
  );
  const secondDigit = mod11Digit(
    document.slice(0, 13),
    [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2],
  );

  return (
    firstDigit === Number(document[12]) && secondDigit === Number(document[13])
  );
}

function normalizeCustomerDocument(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("Documento do titular não informado.");
  }

  const document = value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (isValidCpf(document) || isValidCnpj(document)) return document;

  throw new Error("Informe um CPF ou CNPJ válido do titular da cobrança.");
}
function asaasBaseUrl(): string {
  const environment = Deno.env.get("ASAAS_ENVIRONMENT")?.trim() ?? "sandbox";
  if (environment === "sandbox") return "https://api-sandbox.asaas.com/v3";
  if (environment === "production") return "https://api.asaas.com/v3";
  throw new Error("ASAAS_ENVIRONMENT deve ser sandbox ou production.");
}

function readPrice(secretName: string): number {
  const raw = requiredEnv(secretName);
  const amount = Number(raw);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new Error(`${secretName} deve ser um inteiro positivo em centavos.`);
  }
  return amount;
}

function readPlan(planCode: PlanCode): PlanConfiguration {
  if (planCode === "monthly_launch") {
    return {
      planCode: "neka_monthly",
      cycle: "monthly",
      asaasCycle: "MONTHLY",
      introPriceMinor: readPrice("NEKA_MONTHLY_INTRO_PRICE_CENTS"),
      renewalPriceMinor: readPrice("NEKA_MONTHLY_RENEWAL_PRICE_CENTS"),
      offerCode: "monthly_launch",
      description: "NEKA — plano mensal (primeiro mês promocional)",
    };
  }

  if (planCode === "founder_annual") {
    const renewal = readPrice("NEKA_ANNUAL_PRICE_CENTS");
    return {
      planCode: "neka_founder_annual",
      cycle: "annual",
      asaasCycle: "YEARLY",
      introPriceMinor: readPrice("NEKA_FOUNDER_ANNUAL_INTRO_PRICE_CENTS"),
      renewalPriceMinor: renewal,
      offerCode: "founder_annual",
      description: "NEKA — plano anual fundador (primeiro ano promocional)",
    };
  }

  const annualPrice = readPrice("NEKA_ANNUAL_PRICE_CENTS");
  return {
    planCode: "neka_annual",
    cycle: "annual",
    asaasCycle: "YEARLY",
    introPriceMinor: annualPrice,
    renewalPriceMinor: annualPrice,
    offerCode: null,
    description: "NEKA — plano anual",
  };
}

class AsaasHttpError extends Error {
  constructor(
    readonly status: number,
    readonly method: "GET" | "POST" | "PUT",
    message: string,
  ) {
    super(message);
    this.name = "AsaasHttpError";
  }
}

async function asaasRequest<T>(
  path: string,
  method: "GET" | "POST" | "PUT",
  body?: Record<string, unknown>,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${asaasBaseUrl()}${path}`, {
      method,
      headers: {
        access_token: requiredEnv("ASAAS_API_KEY"),
        "User-Agent": ASAAS_USER_AGENT,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      // Bound the request so a stale checkout lease cannot overlap a retry.
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    const reason =
      error instanceof Error && error.name === "TimeoutError"
        ? "timeout"
        : "network_error";
    throw new Error(`Asaas ${reason}; resultado da operação inconclusivo.`, {
      cause: error,
    });
  }

  const responseBody = await response.json().catch(() => ({}));
  if (!response.ok) {
    const description = Array.isArray(responseBody?.errors)
      ? responseBody.errors
          .map(
            (item: { description?: string }) =>
              item.description ?? "Erro Asaas",
          )
          .join("; ")
      : "O provedor de pagamento recusou a operação.";
    throw new AsaasHttpError(
      response.status,
      method,
      `Asaas (${response.status}): ${description}`,
    );
  }
  return responseBody as T;
}

type CheckoutStage =
  | "created"
  | "customer_create_started"
  | "customer_linked"
  | "subscription_create_started"
  | "provider_linked"
  | "manual_review";

async function updateCheckout(
  admin: SupabaseClient,
  subscriptionId: string,
  leaseToken: string,
  values: Record<string, unknown>,
): Promise<void> {
  const { data, error } = await admin
    .from("billing_subscriptions")
    .update({ ...values, updated_at: new Date().toISOString() })
    .eq("id", subscriptionId)
    .eq("checkout_lease_token", leaseToken)
    .select("id")
    .maybeSingle();
  if (error || !data) {
    throw new Error(
      "A tentativa de contratação perdeu a reserva de processamento.",
    );
  }
}

async function releaseCheckoutLease(
  admin: SupabaseClient,
  subscriptionId: string,
  leaseToken: string,
  values: Record<string, unknown> = {},
): Promise<void> {
  await updateCheckout(admin, subscriptionId, leaseToken, {
    ...values,
    checkout_lease_token: null,
    checkout_lease_until: null,
  });
}

async function findAsaasCustomersByExternalReference(
  organizationId: string,
): Promise<Array<{ id?: string }>> {
  const query = new URLSearchParams({
    externalReference: organizationId,
    limit: "10",
    offset: "0",
  });
  const result = await asaasRequest<{ data?: Array<{ id?: string }> }>(
    `/customers?${query.toString()}`,
    "GET",
  );
  return (result.data ?? []).filter((item) => typeof item.id === "string");
}

async function findAsaasSubscriptionsByExternalReference(
  localSubscriptionId: string,
): Promise<Array<{ id?: string; customer?: string; status?: string }>> {
  const query = new URLSearchParams({
    externalReference: localSubscriptionId,
    includeDeleted: "true",
    limit: "10",
    offset: "0",
  });
  const result = await asaasRequest<{
    data?: Array<{ id?: string; customer?: string; status?: string }>;
  }>(`/subscriptions?${query.toString()}`, "GET");
  return (result.data ?? []).filter((item) => typeof item.id === "string");
}

function dateTomorrowBrazil(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value;
  const year = Number(part("year"));
  const month = Number(part("month"));
  const day = Number(part("day"));
  if (!year || !month || !day)
    throw new Error("Não foi possível calcular o vencimento.");
  const tomorrow = new Date(Date.UTC(year, month - 1, day + 1));
  return `${tomorrow.getUTCFullYear()}-${String(tomorrow.getUTCMonth() + 1).padStart(2, "0")}-${String(tomorrow.getUTCDate()).padStart(2, "0")}`;
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    if (!originIsAllowed(request)) return new Response(null, { status: 403 });
    return preflightResponse(request);
  }
  if (request.method !== "POST") {
    return jsonResponse(request, { error: "Método não permitido." }, 405);
  }
  if (!originIsAllowed(request)) {
    return jsonResponse(request, { error: "Origem não permitida." }, 403);
  }

  try {
    const authorization = request.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) {
      return jsonResponse(request, { error: "Autenticação obrigatória." }, 401);
    }

    const supabaseUrl = requiredEnv("SUPABASE_URL");
    const anonKey =
      Deno.env.get("SUPABASE_ANON_KEY") ??
      requiredEnv("SUPABASE_PUBLISHABLE_KEY");
    const serviceRoleKey = requiredEnv("SUPABASE_SERVICE_ROLE_KEY");

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userResult, error: userError } =
      await userClient.auth.getUser();
    const user = userResult.user;
    if (userError || !user) {
      return jsonResponse(
        request,
        { error: "Sessão inválida ou expirada." },
        401,
      );
    }
    const assurance = await userClient.auth.mfa.getAuthenticatorAssuranceLevel(
      authorization.slice(7),
    );
    if (assurance.error || !assurance.data?.currentLevel) {
      return jsonResponse(
        request,
        { error: "Não foi possível verificar a proteção da sessão." },
        403,
      );
    }
    if (
      assurance.data.nextLevel === "aal2" &&
      assurance.data.currentLevel !== "aal2"
    ) {
      return jsonResponse(
        request,
        { error: "Confirme o segundo fator antes de contratar." },
        403,
      );
    }
    if (!user.email_confirmed_at) {
      return jsonResponse(
        request,
        { error: "Confirme seu e-mail antes de contratar." },
        403,
      );
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const payload = (await request.json().catch(() => null)) as {
      organizationId?: unknown;
      planCode?: unknown;
      billingType?: unknown;
      installments?: unknown;
      customerDocument?: unknown;
    } | null;
    const organizationId =
      typeof payload?.organizationId === "string" ? payload.organizationId : "";
    const planCode = payload?.planCode;
    const billingType = payload?.billingType;
    const card = billingType === "CREDIT_CARD";
    const cardEnv = cardEnvironment(
      supabaseUrl,
      Deno.env.get("ASAAS_ENVIRONMENT")?.trim(),
      request.headers.get("origin"),
    );
    if (card && !cardEnv)
      return jsonResponse(
        request,
        {
          error:
            "O cartão está disponível apenas no aplicativo oficial do ambiente configurado.",
        },
        403,
      );
    const manual = card && planCode !== "monthly_launch";
    const parts = payload?.installments ?? 1;
    if (
      typeof parts !== "number" ||
      !Number.isSafeInteger(parts) ||
      parts < 1 ||
      parts > (manual ? 12 : 1)
    )
      return jsonResponse(
        request,
        { error: "Número de parcelas inválido." },
        400,
      );

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        organizationId,
      )
    ) {
      return jsonResponse(request, { error: "Organização inválida." }, 400);
    }
    if (
      planCode !== "monthly_launch" &&
      planCode !== "annual" &&
      planCode !== "founder_annual"
    ) {
      return jsonResponse(request, { error: "Plano inválido." }, 400);
    }
    if (
      billingType !== "UNDEFINED" &&
      billingType !== "PIX" &&
      billingType !== "BOLETO" &&
      !card
    ) {
      return jsonResponse(
        request,
        {
          error:
            "Forma de pagamento inválida. Escolha uma opção disponível no checkout.",
        },
        400,
      );
    }

    let customerDocument: string;
    try {
      customerDocument = normalizeCustomerDocument(payload?.customerDocument);
    } catch {
      return jsonResponse(
        request,
        { error: "Informe um CPF ou CNPJ válido do titular da cobrança." },
        400,
      );
    }
    const { data: membership, error: membershipError } = await admin
      .from("organization_members")
      .select("role")
      .eq("organization_id", organizationId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (membershipError)
      throw new Error("Não foi possível validar sua permissão.");
    if (!membership || !["owner", "admin"].includes(membership.role)) {
      return jsonResponse(
        request,
        { error: "Somente proprietários ou administradores podem contratar." },
        403,
      );
    }

    const plan = readPlan(planCode);
    if (
      card &&
      (plan.introPriceMinor !==
        (planCode === "monthly_launch"
          ? 5990
          : planCode === "founder_annual"
            ? 59700
            : 99700) ||
        plan.renewalPriceMinor !==
          (planCode === "monthly_launch" ? 11500 : 99700))
    )
      return jsonResponse(
        request,
        {
          error:
            "Os valores do plano precisam de conferência. Nenhuma cobrança foi criada.",
        },
        409,
      );
    const access = await userClient.rpc("office_trial", {
      p_org: organizationId,
      p_start: false,
    });
    if (access.error || access.data?.state === "internal")
      return jsonResponse(
        request,
        { error: "Este escritório não está disponível para contratação." },
        403,
      );
    const expired = await admin
      .from("billing_subscriptions")
      .update({ status: "expired", updated_at: new Date().toISOString() })
      .eq("organization_id", organizationId)
      .not("card_parts", "is", null)
      .eq("status", "active")
      .lte("current_period_end", new Date().toISOString());
    if (expired.error) throw Error("Falha ao conferir o período");
    if (planCode === "founder_annual") {
      const prior = await admin
        .from("billing_subscriptions")
        .select("id")
        .eq("organization_id", organizationId)
        .eq("plan_code", "neka_founder_annual")
        .not("current_period_start", "is", null)
        .limit(1);
      if (prior.error || prior.data?.length)
        return jsonResponse(
          request,
          {
            error:
              "A oferta já foi utilizada. Escolha o plano Anual para renovar.",
          },
          409,
        );
    }
    const cardResponse = (p: CardPayment, order: string, customer: string) => {
      if (
        !cardLink(p.invoiceUrl, cardEnv) ||
        p.externalReference !== order ||
        p.customer !== customer ||
        p.subscription ||
        p.status !== "PENDING" ||
        p.billingType !== "CREDIT_CARD" ||
        !!p.installment !== parts > 1 ||
        p.deleted
      )
        throw Error("Confira a fatura no Asaas antes de continuar.");
      return jsonResponse(request, {
        success: true,
        status: "pending",
        planCode,
        billingType,
        installments: parts,
        cycle: "annual",
        currency: "BRL",
        introAmountMinor: plan.introPriceMinor,
        renewalAmountMinor: plan.renewalPriceMinor,
        paymentUrl: p.invoiceUrl,
        message:
          "Pagamento único do ano, sem renovação automática. Pague na página segura do Asaas.",
      });
    };

    const introAmount = Number((plan.introPriceMinor / 100).toFixed(2));
    const { data: organization, error: organizationError } = await admin
      .from("organizations")
      .select("id, name")
      .eq("id", organizationId)
      .single();
    if (organizationError || !organization)
      throw new Error("Escritório não encontrado.");
    if (!user.email)
      throw new Error(
        "A conta precisa ter um e-mail confirmado para cobrança.",
      );

    const { data: profile } = await admin
      .from("profiles")
      .select("full_name")
      .eq("id", user.id)
      .maybeSingle();
    const customerName = (
      customerDocument.length === 14
        ? organization.name
        : profile?.full_name?.trim() || organization.name
    ).slice(0, 100);

    let localSubscription: {
      id: string;
      status: string;
      provider_subscription_id: string | null;
      provider_customer_id: string | null;
      checkout_stage: CheckoutStage;
      checkout_billing_type: string | null;
      checkout_lease_until: string | null;
      founder_slot: number | null;
    };
    const leaseToken = crypto.randomUUID();
    const { data: existing, error: existingError } = await admin
      .from("billing_subscriptions")
      .select(
        "id, status, provider_subscription_id, provider_customer_id, checkout_stage, checkout_billing_type, checkout_lease_until, plan_code, amount_minor, renewal_amount_minor, founder_slot,card_parts,card_first_id",
      )
      .eq("organization_id", organizationId)
      .in("status", ["pending", "active", "past_due"])
      .maybeSingle();
    if (existingError)
      throw new Error("Não foi possível verificar a assinatura atual.");

    // Legacy orders keep their original payment link. New annual contracts
    // require an explicit method so the customer cannot start recurring card billing.
    if (
      !existing &&
      billingType === "UNDEFINED" &&
      planCode !== "monthly_launch"
    )
      return jsonResponse(
        request,
        {
          error: "Selecione Pix, boleto ou cartão na NEKA antes de continuar.",
        },
        409,
      );
    if (existing && existing.status !== "pending") {
      return jsonResponse(
        request,
        {
          error:
            "Este escritório já possui uma assinatura vigente. Regularize ou cancele a assinatura existente antes de criar outra.",
          status: existing.status,
        },
        409,
      );
    }

    // Also detect quarantined legacy attempts whose local status is already
    // canceled. Older versions could cancel a row after an inconclusive POST,
    // so checking only pending/active/past_due would allow a duplicate checkout.
    const { data: unresolvedReview, error: unresolvedReviewError } = await admin
      .from("billing_subscriptions")
      .select("id")
      .eq("organization_id", organizationId)
      .eq("checkout_stage", "manual_review")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (unresolvedReviewError) {
      throw new Error(
        "Não foi possível verificar tentativas que precisam de conferência.",
      );
    }
    if (unresolvedReview && unresolvedReview.id !== existing?.id) {
      return jsonResponse(
        request,
        {
          error:
            "Existe uma tentativa anterior que precisa ser conferida no Asaas antes de iniciar outra contratação. Nenhuma nova assinatura foi criada. Entre em contato com o suporte.",
          status: "manual_review",
        },
        409,
      );
    }

    if (existing) {
      if (
        existing.checkout_stage === "manual_review" ||
        !existing.checkout_billing_type
      ) {
        return jsonResponse(
          request,
          {
            error:
              "A tentativa anterior precisa ser conferida no provedor antes de uma nova cobrança. Nenhuma nova assinatura foi criada automaticamente. Entre em contato com o suporte.",
            status: "manual_review",
          },
          409,
        );
      }

      const sameCheckout =
        existing.plan_code === plan.planCode &&
        Number(existing.amount_minor) === plan.introPriceMinor &&
        Number(existing.renewal_amount_minor) === plan.renewalPriceMinor &&
        existing.checkout_billing_type === billingType &&
        existing.card_parts === (manual ? parts : null);
      if (!sameCheckout) {
        return jsonResponse(
          request,
          {
            legacyCheckout: existing.checkout_billing_type === "UNDEFINED",
            error:
              "Já existe uma tentativa de contratação para este escritório com outro plano ou forma de pagamento. Resolva essa tentativa antes de iniciar outra.",
          },
          409,
        );
      }

      if (manual && existing.card_first_id && existing.provider_customer_id) {
        const first = await asaasRequest<CardPayment>(
          "/payments/" + encodeURIComponent(existing.card_first_id),
          "GET",
        );
        if (first.id !== existing.card_first_id)
          throw Error("Fatura divergente");
        return cardResponse(first, existing.id, existing.provider_customer_id);
      }
      if (existing.provider_subscription_id) {
        let paymentUrl: string | null = null;
        try {
          const payments = await asaasRequest<{
            data?: Array<{ invoiceUrl?: string; bankSlipUrl?: string }>;
          }>(
            `/subscriptions/${encodeURIComponent(existing.provider_subscription_id)}/payments?offset=0&limit=5`,
            "GET",
          );
          paymentUrl =
            payments.data?.[0]?.invoiceUrl ??
            payments.data?.[0]?.bankSlipUrl ??
            null;
        } catch {
          // Payment generation can be asynchronous; the webhook remains authoritative.
        }
        return jsonResponse(
          request,
          {
            success: true,
            status: "pending",
            planCode,
            cycle: plan.cycle,
            billingType,
            introAmountMinor: plan.introPriceMinor,
            renewalAmountMinor: plan.renewalPriceMinor,
            currency: "BRL",
            paymentUrl: card ? cardLink(paymentUrl, cardEnv) : paymentUrl,
            founderSlot: existing.founder_slot,
            message: paymentUrl
              ? "A assinatura já foi criada. Conclua o primeiro pagamento para ativar o escritório."
              : "A assinatura já foi criada. A primeira cobrança está sendo preparada; o acesso será liberado após a confirmação do pagamento.",
          },
          200,
        );
      }

      const { data: claimed, error: claimError } = await admin.rpc(
        "claim_neka_billing_checkout_attempt",
        {
          p_subscription_id: existing.id,
          p_lease_token: leaseToken,
        },
      );
      if (claimError) {
        throw new Error(
          "Não foi possível reservar a tentativa para recuperação.",
        );
      }
      const claimRow = Array.isArray(claimed) ? claimed[0] : null;
      if (!claimRow) {
        return jsonResponse(
          request,
          {
            error:
              "A contratação já está sendo processada. Aguarde alguns instantes antes de tentar novamente.",
          },
          409,
        );
      }

      localSubscription = {
        id: existing.id,
        status: existing.status,
        provider_subscription_id: existing.provider_subscription_id,
        provider_customer_id: existing.provider_customer_id,
        checkout_stage: claimRow.checkout_stage as CheckoutStage,
        checkout_billing_type: existing.checkout_billing_type,
        checkout_lease_until: null,
        founder_slot: existing.founder_slot,
      };
    } else {
      const { data: inserted, error: localInsertError } = await admin
        .from("billing_subscriptions")
        .insert({
          organization_id: organizationId,
          provider: "asaas",
          plan_code: plan.planCode,
          status: "pending",
          currency: "BRL",
          amount_minor: plan.introPriceMinor,
          renewal_amount_minor: plan.renewalPriceMinor,
          offer_code: plan.offerCode,
          checkout_stage: "created",
          checkout_billing_type: billingType,
          card_parts: manual ? parts : null,
          checkout_lease_token: leaseToken,
          checkout_lease_until: new Date(Date.now() + 180_000).toISOString(),
        })
        .select(
          "id, status, provider_subscription_id, provider_customer_id, checkout_stage, checkout_billing_type, checkout_lease_until, founder_slot",
        )
        .single();
      if (localInsertError || !inserted) {
        if (localInsertError?.code === "23505") {
          return jsonResponse(
            request,
            {
              error:
                "Já existe uma tentativa de assinatura em andamento para este escritório.",
            },
            409,
          );
        }
        throw new Error("Não foi possível iniciar a contratação.");
      }
      localSubscription = inserted as typeof localSubscription;
    }

    try {
      let founderSlot: number | null = localSubscription.founder_slot;
      if (plan.offerCode === "founder_annual" && founderSlot === null) {
        const { data, error } = await admin.rpc("reserve_neka_founder_slot", {
          p_subscription_id: localSubscription.id,
          p_organization_id: organizationId,
        });
        if (error)
          throw new Error("Não foi possível reservar a oferta fundador.");
        if (data === null) {
          await releaseCheckoutLease(admin, localSubscription.id, leaseToken, {
            status: "canceled",
            canceled_at: new Date().toISOString(),
            offer_code: null,
            founder_slot: null,
            founder_slot_reserved_until: null,
            // No provider POST has happened, so this is a normal canceled
            // attempt, not an ambiguous provider operation requiring review.
            checkout_stage: "created",
          });
          return jsonResponse(
            request,
            { error: "As 20 vagas da oferta fundador já foram reservadas." },
            409,
          );
        }
        founderSlot = Number(data);
      }

      // A previous customer POST may have completed even if its response was lost.
      // Reconcile that stable externalReference before any further remote creation.
      let providerCustomerId: string | null =
        localSubscription.provider_customer_id;
      if (localSubscription.checkout_stage === "customer_create_started") {
        const matches =
          await findAsaasCustomersByExternalReference(organizationId);
        if (matches.length !== 1 || !matches[0].id) {
          await releaseCheckoutLease(admin, localSubscription.id, leaseToken, {
            checkout_stage: "manual_review",
            checkout_last_error:
              matches.length > 1
                ? "multiple_customers_for_external_reference"
                : "customer_creation_result_not_found",
          });
          return jsonResponse(
            request,
            {
              error:
                "Não foi possível confirmar o cadastro de cobrança anterior no Asaas. Por segurança, nenhuma nova cobrança foi criada. Entre em contato com o suporte para conferência.",
              status: "manual_review",
            },
            409,
          );
        }
        providerCustomerId = matches[0].id;
        const { error: mappingError } = await admin
          .from("billing_customers")
          .upsert(
            {
              organization_id: organizationId,
              provider: "asaas",
              provider_customer_id: providerCustomerId,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "organization_id" },
          );
        if (mappingError)
          throw new Error(
            "Não foi possível recuperar o vínculo do cliente de cobrança.",
          );
        await updateCheckout(admin, localSubscription.id, leaseToken, {
          provider_customer_id: providerCustomerId,
          checkout_stage: "customer_linked",
        });
        localSubscription.checkout_stage = "customer_linked";
      }

      // A previous subscription POST may also have completed without a response.
      // Search by the stable local subscription UUID; never issue another POST if uncertain.
      if (localSubscription.checkout_stage === "subscription_create_started") {
        if (manual) {
          const existingPayments = await asaasRequest<{
            data: CardPayment[];
            hasMore: boolean;
          }>(
            "/payments?limit=100&externalReference=" +
              encodeURIComponent(localSubscription.id),
            "GET",
          );
          const first = existingPayments.data.find(
            (x) => parts === 1 || x.installmentNumber === 1,
          );
          if (
            !first?.id ||
            !providerCustomerId ||
            existingPayments.hasMore ||
            existingPayments.data.length !== parts ||
            existingPayments.data.some(
              (x) =>
                x.installment !== first.installment ||
                x.externalReference !== localSubscription.id ||
                x.customer !== providerCustomerId,
            )
          )
            throw Error("Parcelamento pendente de conferência no Asaas.");
          const response = cardResponse(
            first,
            localSubscription.id,
            providerCustomerId,
          );
          await releaseCheckoutLease(admin, localSubscription.id, leaseToken, {
            card_first_id: first.id,
            card_group_id: first.installment ?? null,
            checkout_stage: "provider_linked",
            checkout_last_error: null,
          });
          return response;
        }
        const matches = await findAsaasSubscriptionsByExternalReference(
          localSubscription.id,
        );
        if (matches.length !== 1 || !matches[0].id) {
          await releaseCheckoutLease(admin, localSubscription.id, leaseToken, {
            checkout_stage: "manual_review",
            checkout_last_error:
              matches.length > 1
                ? "multiple_subscriptions_for_external_reference"
                : "subscription_creation_result_not_found",
          });
          return jsonResponse(
            request,
            {
              error:
                "Não foi possível confirmar o resultado da assinatura anterior no Asaas. Por segurança, nenhuma segunda assinatura foi criada. Entre em contato com o suporte para conferência.",
              status: "manual_review",
            },
            409,
          );
        }
        const recovered = matches[0];
        const recoveredCustomerId = recovered.customer ?? providerCustomerId;
        await releaseCheckoutLease(admin, localSubscription.id, leaseToken, {
          provider_customer_id: recoveredCustomerId,
          provider_subscription_id: recovered.id,
          checkout_stage: "provider_linked",
          checkout_last_error: null,
        });
        let paymentUrl: string | null = null;
        try {
          const payments = await asaasRequest<{
            data?: Array<{ invoiceUrl?: string; bankSlipUrl?: string }>;
          }>(
            `/subscriptions/${encodeURIComponent(recovered.id!)}/payments?offset=0&limit=5`,
            "GET",
          );
          paymentUrl =
            payments.data?.[0]?.invoiceUrl ??
            payments.data?.[0]?.bankSlipUrl ??
            null;
        } catch {
          // The payment may be generated asynchronously.
        }
        return jsonResponse(
          request,
          {
            success: true,
            status: "pending",
            planCode,
            cycle: plan.cycle,
            billingType,
            introAmountMinor: plan.introPriceMinor,
            renewalAmountMinor: plan.renewalPriceMinor,
            currency: "BRL",
            paymentUrl: card ? cardLink(paymentUrl, cardEnv) : paymentUrl,
            founderSlot,
            message: paymentUrl
              ? "A assinatura anterior foi localizada e vinculada. Conclua o primeiro pagamento para ativar o escritório."
              : "A assinatura anterior foi localizada e vinculada. A primeira cobrança pode estar sendo preparada; o acesso será liberado após a confirmação do pagamento.",
          },
          200,
        );
      }

      const { data: customerMapping, error: customerLookupError } = await admin
        .from("billing_customers")
        .select("provider_customer_id")
        .eq("organization_id", organizationId)
        .maybeSingle();
      if (customerLookupError)
        throw new Error("Não foi possível consultar o cadastro de cobrança.");

      if (providerCustomerId) {
        // Recovered or already linked customer.
      } else if (customerMapping?.provider_customer_id) {
        providerCustomerId = customerMapping.provider_customer_id;
      } else {
        await updateCheckout(admin, localSubscription.id, leaseToken, {
          checkout_stage: "customer_create_started",
        });
        const createdCustomer = await asaasRequest<{ id: string }>(
          "/customers",
          "POST",
          {
            name: customerName,
            email: user.email,
            cpfCnpj: customerDocument,
            ...(card && cardEnv === "sandbox"
              ? { notificationDisabled: true }
              : {}),
            externalReference: organizationId,
          },
        );
        if (!createdCustomer.id) {
          throw new Error(
            "Asaas não confirmou o ID do cliente; resultado inconclusivo.",
          );
        }
        providerCustomerId = createdCustomer.id;
      }

      if (!providerCustomerId) {
        throw new Error("Não foi possível identificar o cliente de cobrança.");
      }

      // Persist the customer link before moving on to subscription creation.
      const { error: customerSaveError } = await admin
        .from("billing_customers")
        .upsert(
          {
            organization_id: organizationId,
            provider: "asaas",
            provider_customer_id: providerCustomerId,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "organization_id" },
        );
      if (customerSaveError) {
        throw new Error(
          "O cliente pode ter sido criado no provedor, mas o vínculo interno não foi confirmado. A tentativa foi preservada para reconciliação.",
        );
      }
      await updateCheckout(admin, localSubscription.id, leaseToken, {
        provider_customer_id: providerCustomerId,
        checkout_stage: "customer_linked",
        checkout_last_error: null,
      });

      // PUT is safe to repeat; this only updates the customer already linked locally.
      await asaasRequest<{ id: string }>(
        `/customers/${encodeURIComponent(providerCustomerId)}`,
        "PUT",
        {
          name: customerName,
          email: user.email,
          cpfCnpj: customerDocument,
        },
      );

      await updateCheckout(admin, localSubscription.id, leaseToken, {
        checkout_stage: "subscription_create_started",
      });
      if (manual) {
        const first = await asaasRequest<CardPayment>(
          "/payments",
          "POST",
          annualInvoice(
            providerCustomerId,
            localSubscription.id,
            plan.introPriceMinor,
            parts,
            dateTomorrowBrazil(),
            plan.description,
          ),
        );
        if (!first.id) throw Error("Fatura não confirmada");
        const response = cardResponse(
          first,
          localSubscription.id,
          providerCustomerId,
        );
        await releaseCheckoutLease(admin, localSubscription.id, leaseToken, {
          card_first_id: first.id,
          card_group_id: first.installment ?? null,
          checkout_stage: "provider_linked",
          checkout_last_error: null,
        });
        return response;
      }
      const subscription = await asaasRequest<{ id: string; status?: string }>(
        "/subscriptions",
        "POST",
        {
          customer: providerCustomerId,
          billingType,
          value: introAmount,
          nextDueDate: dateTomorrowBrazil(),
          cycle: plan.asaasCycle,
          description: plan.description,
          externalReference: localSubscription.id,
        },
      );
      if (!subscription.id) {
        throw new Error(
          "O Asaas não confirmou o ID da assinatura; resultado inconclusivo.",
        );
      }

      await releaseCheckoutLease(admin, localSubscription.id, leaseToken, {
        provider_customer_id: providerCustomerId,
        provider_subscription_id: subscription.id,
        checkout_stage: "provider_linked",
        checkout_last_error: null,
      });

      let paymentUrl: string | null = null;
      try {
        const payments = await asaasRequest<{
          data?: Array<{
            id?: string;
            invoiceUrl?: string;
            bankSlipUrl?: string;
            status?: string;
            value?: number;
          }>;
        }>(
          `/subscriptions/${encodeURIComponent(subscription.id)}/payments?offset=0&limit=5`,
          "GET",
        );
        const firstPayment = payments.data?.[0];
        paymentUrl =
          firstPayment?.invoiceUrl ?? firstPayment?.bankSlipUrl ?? null;
      } catch {
        // The first invoice can be generated asynchronously. The webhook remains the source of truth.
      }

      return jsonResponse(
        request,
        {
          success: true,
          status: "pending",
          planCode,
          cycle: plan.cycle,
          billingType,
          introAmountMinor: plan.introPriceMinor,
          renewalAmountMinor: plan.renewalPriceMinor,
          currency: "BRL",
          paymentUrl: card ? cardLink(paymentUrl, cardEnv) : paymentUrl,
          founderSlot,
          message: paymentUrl
            ? "Assinatura criada. Conclua o primeiro pagamento para ativar o escritório. O preço recorrente será atualizado após a confirmação."
            : "Assinatura criada. A primeira cobrança está sendo preparada; o acesso será liberado após a confirmação do pagamento.",
        },
        201,
      );
    } catch (error) {
      // For ambiguous POST outcomes preserve the pending row, stable externalReference,
      // and founder reservation. A later request must reconcile before any new POST.
      if (
        error instanceof AsaasHttpError &&
        error.method === "POST" &&
        [400, 401, 403, 422].includes(error.status)
      ) {
        // A definitive provider rejection is still quarantined for support.
        // Keep the local row pending so the organization-level unique index and
        // the manual_review lookup both prevent a fresh checkout until resolved.
        await releaseCheckoutLease(admin, localSubscription.id, leaseToken, {
          founder_slot: null,
          founder_slot_reserved_until: null,
          offer_code: null,
          checkout_stage: "manual_review",
          checkout_last_error: `definitive_provider_http_${error.status}`,
        }).catch(() => undefined);
      } else {
        await releaseCheckoutLease(admin, localSubscription.id, leaseToken, {
          checkout_last_error:
            error instanceof AsaasHttpError
              ? `provider_http_${error.status}`
              : "provider_or_database_result_inconclusive",
        }).catch(() => undefined);
      }
      throw error;
    }
  } catch (error) {
    console.error(
      "create-asaas-subscription failed",
      error instanceof AsaasHttpError ? error.status : "checkout_error",
    );
    if (error instanceof AsaasHttpError)
      return jsonResponse(
        request,
        {
          error:
            "O Asaas não confirmou a operação. Peça ao suporte para conferir a tentativa antes de pagar.",
        },
        502,
      );
    const message =
      error instanceof Error
        ? error.message
        : "Não foi possível iniciar a assinatura.";
    return jsonResponse(request, { error: message }, 500);
  }
});
