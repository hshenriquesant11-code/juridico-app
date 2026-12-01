import { createClient } from "@supabase/supabase-js";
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

async function asaasRequest<T>(
  path: string,
  method: "GET" | "POST" | "PUT",
  body?: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(`${asaasBaseUrl()}${path}`, {
    method,
    headers: {
      access_token: requiredEnv("ASAAS_API_KEY"),
      "User-Agent": ASAAS_USER_AGENT,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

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
    throw new Error(`Asaas (${response.status}): ${description}`);
  }
  return responseBody as T;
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
      customerDocument?: unknown;
    } | null;
    const organizationId =
      typeof payload?.organizationId === "string" ? payload.organizationId : "";
    const planCode = payload?.planCode;
    const billingType = payload?.billingType;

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
      billingType !== "BOLETO"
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

    const { data: existing, error: existingError } = await admin
      .from("billing_subscriptions")
      .select("id, status, provider_subscription_id")
      .eq("organization_id", organizationId)
      .in("status", ["pending", "active", "past_due"])
      .maybeSingle();
    if (existingError)
      throw new Error("Não foi possível verificar a assinatura atual.");
    if (existing) {
      return jsonResponse(
        request,
        {
          error:
            "Este escritório já possui uma assinatura pendente ou vigente. Regularize ou cancele a assinatura existente antes de criar outra.",
          status: existing.status,
        },
        409,
      );
    }

    const plan = readPlan(planCode);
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

    const { data: localSubscription, error: localInsertError } = await admin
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
      })
      .select("id")
      .single();
    if (localInsertError || !localSubscription) {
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

    let providerSubscriptionCreated = false;
    try {
      let founderSlot: number | null = null;
      if (plan.offerCode === "founder_annual") {
        const { data, error } = await admin.rpc("reserve_neka_founder_slot", {
          p_subscription_id: localSubscription.id,
          p_organization_id: organizationId,
        });
        if (error)
          throw new Error("Não foi possível reservar a oferta fundador.");
        if (data === null) {
          await admin
            .from("billing_subscriptions")
            .update({
              status: "canceled",
              canceled_at: new Date().toISOString(),
              offer_code: null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", localSubscription.id);
          return jsonResponse(
            request,
            { error: "As 20 vagas da oferta fundador já foram reservadas." },
            409,
          );
        }
        founderSlot = Number(data);
      }

      let providerCustomerId: string | null = null;
      const { data: customerMapping, error: customerLookupError } = await admin
        .from("billing_customers")
        .select("provider_customer_id")
        .eq("organization_id", organizationId)
        .maybeSingle();
      if (customerLookupError)
        throw new Error("Não foi possível consultar o cadastro de cobrança.");

      if (customerMapping?.provider_customer_id) {
        providerCustomerId = customerMapping.provider_customer_id;
        await asaasRequest<{ id: string }>(
          `/customers/${encodeURIComponent(customerMapping.provider_customer_id)}`,
          "PUT",
          {
            name: customerName,
            email: user.email,
            cpfCnpj: customerDocument,
          },
        );
      } else {
        const createdCustomer = await asaasRequest<{ id: string }>(
          "/customers",
          "POST",
          {
            name: customerName,
            email: user.email,
            cpfCnpj: customerDocument,
            externalReference: organizationId,
          },
        );
        providerCustomerId = createdCustomer.id;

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
        if (customerSaveError)
          throw new Error(
            "O cliente foi criado no provedor, mas não foi possível salvar seu vínculo interno.",
          );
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
      if (!subscription.id)
        throw new Error("O Asaas não retornou o ID da assinatura.");
      providerSubscriptionCreated = true;

      const { error: subscriptionUpdateError } = await admin
        .from("billing_subscriptions")
        .update({
          provider_customer_id: providerCustomerId,
          provider_subscription_id: subscription.id,
          updated_at: new Date().toISOString(),
        })
        .eq("id", localSubscription.id);
      if (subscriptionUpdateError) {
        throw new Error(
          "Assinatura criada no Asaas, mas o vínculo interno precisa de reconciliação manual.",
        );
      }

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
          paymentUrl,
          founderSlot,
          message: paymentUrl
            ? "Assinatura criada. Conclua o primeiro pagamento para ativar o escritório. O preço recorrente será atualizado após a confirmação."
            : "Assinatura criada. A primeira cobrança está sendo preparada; o acesso será liberado após a confirmação do pagamento.",
        },
        201,
      );
    } catch (error) {
      // If the provider subscription was not created, release any reserved founder slot.
      // If it was created but the local link failed, keep the row for reconciliation.
      if (!providerSubscriptionCreated) {
        await admin
          .from("billing_subscriptions")
          .update({
            status: "canceled",
            canceled_at: new Date().toISOString(),
            founder_slot: null,
            offer_code: null,
            updated_at: new Date().toISOString(),
          })
          .eq("id", localSubscription.id);
      }
      throw error;
    }
  } catch (error) {
    console.error(
      "create-asaas-subscription failed",
      error instanceof Error ? error.message : "Unknown error",
    );
    const message =
      error instanceof Error
        ? error.message
        : "Não foi possível iniciar a assinatura.";
    return jsonResponse(request, { error: message }, 500);
  }
});
