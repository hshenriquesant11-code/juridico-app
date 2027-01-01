import { useTrial } from "../../app/providers/useTrial";
import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useAuth } from "../../app/providers/useAuth";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { Icon } from "../../components/ui/Icon";

type BillingPlanCode = "monthly_launch" | "annual" | "founder_annual";
type BillingType = "UNDEFINED" | "PIX" | "BOLETO" | "CREDIT_CARD";

interface CheckoutResponse {
  success?: boolean;
  error?: string;
  status?: string;
  planCode?: string;
  billingType?: BillingType;
  introAmountMinor?: number;
  renewalAmountMinor?: number;
  currency?: string;
  paymentUrl?: string | null;
}

// O checkout só devolve instruções conhecidas. Mensagens arbitrárias podem
// conter dados do titular e identificadores dos serviços de pagamento.
const checkoutHints = new Set([
  "Confirme o segundo fator antes de contratar.",
  "Confirme seu e-mail antes de contratar.",
  "Sessão inválida ou expirada.",
  "Informe um CPF ou CNPJ válido do titular da cobrança.",
  "Os valores do plano precisam de conferência. Nenhuma cobrança foi criada.",
  "A oferta já foi utilizada. Escolha o plano Anual para renovar.",
  "As 20 vagas da oferta fundador já foram reservadas.",
  "A contratação já está sendo processada. Aguarde alguns instantes antes de tentar novamente.",
  "Já existe uma tentativa de assinatura em andamento para este escritório.",
  "Já existe uma tentativa de contratação para este escritório com outro plano ou forma de pagamento. Resolva essa tentativa antes de iniciar outra.",
  "Este escritório já possui uma assinatura vigente. Regularize ou cancele a assinatura existente antes de criar outra.",
]);

function checkoutHint(message: unknown) {
  return typeof message === "string" && checkoutHints.has(message)
    ? message
    : "Consulte a situação da assinatura ou fale com o suporte antes de repetir a operação.";
}

function paymentLink(value: unknown) {
  if (typeof value !== "string") return null;
  try {
    const target = new URL(value);
    if (
      target.username ||
      target.password ||
      target.protocol !== "https:" ||
      target.port
    )
      return null;
    const sandbox = target.hostname === "sandbox.asaas.com";
    const live = ["www.asaas.com", "asaas.com"].includes(target.hostname);
    if (!sandbox && !live) return null;
    const origin = window.location.origin;
    if (
      (origin === "https://app.nekajuridico.com.br" && !live) ||
      (origin === "https://neka-staging.pages.dev" && !sandbox)
    )
      return null;
    return target.href;
  } catch {
    return null;
  }
}

const plans = [
  {
    code: "founder_annual",
    name: "Fundador",
    price: "R$ 597,00",
    period: "Primeiro ano",
    renewal: "Depois, R$ 997,00 por ano",
    description: "Equivale a R$ 49,75 por mês, com cobrança anual.",
  },
  {
    code: "annual",
    name: "Anual",
    price: "R$ 997,00",
    period: "Por ano",
    renewal: "Renovação de R$ 997,00 por ano",
    description: "Um único pagamento para os próximos 12 meses.",
  },
  {
    code: "monthly_launch",
    name: "Mensal",
    price: "R$ 59,90",
    period: "Primeiro mês",
    renewal: "Depois, R$ 115,00 por mês",
    description: "Para quem prefere pagar mês a mês.",
  },
] as const;
function previewParts(plan: BillingPlanCode, count: number) {
  const total = plan === "founder_annual" ? 59700 : 99700;
  const value = Math.floor(total / count);
  const last = total - value * (count - 1);
  const format = (cents: number) =>
    (cents / 100).toLocaleString("pt-BR", {
      style: "currency",
      currency: "BRL",
    });
  return count === 1
    ? "À vista"
    : value === last
      ? count + "x de " + format(value)
      : count - 1 + "x de " + format(value) + " e a última de " + format(last);
}
const cardSandbox =
  window.location.hostname === "neka-staging.pages.dev" ||
  import.meta.env.MODE === "test";
const cardAvailable =
  cardSandbox || window.location.origin === "https://app.nekajuridico.com.br";
const methods = [
  ...(cardAvailable
    ? [{ code: "CREDIT_CARD", name: "Cartão de crédito" } as const]
    : []),
  { code: "UNDEFINED", name: "Retomar cobrança anterior do Asaas" },
  { code: "PIX", name: "Pix" },
  { code: "BOLETO", name: "Boleto bancário" },
] as const;
function focusHeading(node: HTMLHeadingElement | null) {
  node?.focus();
}

export function SubscriptionPanel() {
  const { organization, subscriptionStatus, refreshSubscription } =
    useOrganization();
  const { session, authClient: supabase } = useAuth();
  const [review, setReview] = useState(false);
  const [check, setCheck] = useState<"idle" | "checking" | "checked" | "error">(
    "idle",
  );
  const inFlight = useRef(false);
  const [selectedPlan, setSelectedPlan] = useState<BillingPlanCode | null>(
    null,
  );
  const [billingType, setBillingType] = useState<BillingType>("PIX");
  const [hasLegacy, setHasLegacy] = useState(false);
  const [parts, setParts] = useState(1);
  const manual =
    billingType === "CREDIT_CARD" &&
    selectedPlan !== null &&
    selectedPlan !== "monthly_launch";
  const [customerDocument, setCustomerDocument] = useState("");

  const canManageBilling =
    organization?.role === "owner" || organization?.role === "admin";

  const availability = useQuery({
    queryKey: ["founder-availability", organization?.id, session?.user.id],
    enabled: !!(
      canManageBilling &&
      organization?.id &&
      session &&
      supabase &&
      (subscriptionStatus === "active" || subscriptionStatus === "inactive")
    ),
    retry: false,
    refetchInterval: 60000,
    queryFn: async () => {
      if (!supabase || !organization?.id) return null;
      const { data, error } = await supabase.rpc("neka_founder_availability", {
        p_organization_id: organization.id,
      });
      return !error &&
        typeof data === "number" &&
        Number.isInteger(data) &&
        data >= 0 &&
        data <= 20
        ? data
        : null;
    },
  });
  const checkoutMutation = useMutation<
    CheckoutResponse,
    Error,
    { planCode: BillingPlanCode; billingType: BillingType }
  >({
    mutationFn: async ({ planCode, billingType }) => {
      if (!supabase) {
        throw new Error("O serviço de autenticação não está configurado.");
      }

      if (!session?.access_token) {
        throw new Error("Sua sessão expirou. Entre novamente na NEKA.");
      }

      if (!organization?.id) {
        throw new Error("Nenhum escritório está selecionado.");
      }

      const { data, error } = await supabase.functions
        .invoke<CheckoutResponse>("create-asaas-subscription", {
          body: {
            organizationId: organization.id,
            planCode,
            billingType,
            customerDocument,
            ...(manual ? { installments: parts } : {}),
          },
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        })
        .catch(() => {
          throw new Error(checkoutHint(null));
        });

      if (error) {
        let message: unknown;
        const context = "context" in error ? error.context : undefined;

        if (context instanceof Response) {
          const responseBody = (await context
            .clone()
            .json()
            .catch(() => null)) as {
            error?: unknown;
            legacyCheckout?: boolean;
          } | null;
          if (responseBody?.legacyCheckout === true) setHasLegacy(true);

          if (typeof responseBody?.error === "string") {
            message = responseBody.error;
          }
        }

        throw new Error(checkoutHint(message));
      }

      if (data?.success !== true) {
        throw new Error(checkoutHint(data?.error));
      }

      return { success: true, paymentUrl: paymentLink(data.paymentUrl) };
    },
    onSuccess: () => {
      setCustomerDocument("");
      setCheck("idle");
    },
    onSettled: () => {
      inFlight.current = false;
      void availability.refetch();
    },
    retry: false,
  });

  const slots = availability.isError ? null : availability.data;
  const plan = plans.find((item) => item.code === selectedPlan);
  const checkoutResult = checkoutMutation.data;
  const paymentUrl = checkoutResult?.paymentUrl;
  const busy = checkoutMutation.isPending;
  const documentId = customerDocument.toUpperCase().replace(/[.\s/-]/g, "");
  const validShape = /^(?:[0-9]{11}|[A-Z0-9]{12}[0-9]{2})$/.test(documentId);
  const trial = useTrial();
  // O acesso também pode vir de um teste ou de uma conta interna.
  const trialState = trial.isSuccess ? trial.data?.state : undefined;
  const testing = trialState === "trial";
  const checking = check === "checking";
  const checkingAccess =
    checking ||
    (subscriptionStatus === "active" && (trial.isPending || trial.isFetching));
  const active =
    subscriptionStatus === "active" &&
    !checkingAccess &&
    (trialState === "unavailable" || trialState === "ended");
  async function verifySubscription() {
    if (checking) return;
    setCheck("checking");
    // A consulta não reenvia o checkout nem inicia um teste.
    const checks = await Promise.allSettled([
      refreshSubscription(),
      ...(subscriptionStatus === "active"
        ? [trial.refetch({ cancelRefetch: false, throwOnError: true })]
        : []),
    ]);
    setCheck(
      checks.some((result) => result.status === "rejected")
        ? "error"
        : "checked",
    );
  }
  const eligible =
    canManageBilling &&
    !!organization?.id &&
    !!session &&
    (subscriptionStatus === "inactive" ||
      (testing && subscriptionStatus === "active"));
  const canSubmit =
    eligible && validShape && !!plan && !busy && !checkoutResult;
  function confirm() {
    if (!review || !selectedPlan || !canSubmit || inFlight.current) return;
    inFlight.current = true;
    checkoutMutation.mutate({ planCode: selectedPlan, billingType });
  }
  const missingLinkNotice = checkoutResult && !paymentUrl && (
    <p>
      O link da cobrança ainda não está disponível. Não inicie outra
      contratação. Para obter o link,{" "}
      <a href="mailto:prismaa.agency@gmail.com">fale com o suporte</a>.
    </p>
  );
  const catalog = (
    <>
      <div className="billing-heading">
        {active ? (
          <h3>Comparar planos</h3>
        ) : (
          <h2 id="billing-title">Escolha seu plano</h2>
        )}
        <p>
          Todos os planos incluem até cinco pessoas por escritório.
          {testing &&
            " A assinatura começa com a confirmação do pagamento, mesmo durante o teste."}
        </p>
        <ul className="plan-features">
          {(
            [
              ["cases", "Clientes e casos"],
              ["documents", "Documentos"],
              ["tasks", "Agenda e tarefas"],
              ["finance", "Financeiro"],
            ] as const
          ).map(([icon, label]) => (
            <li key={icon}>
              <Icon name={icon} size={16} />
              {label}
            </li>
          ))}
        </ul>
      </div>
      {!active && !canManageBilling && (
        <p className="billing-notice">
          Peça ao proprietário ou a um administrador do escritório para
          contratar a assinatura.
        </p>
      )}
      <div
        className="billing-plans"
        role="group"
        aria-label="Planos de assinatura"
      >
        {plans.map((item) => {
          const founder = item.code === "founder_annual";
          const selected = eligible && item.code === selectedPlan;
          const className = [
            "billing-plan-card",
            founder ? "founder-plan" : "",
            selected ? "is-selected" : "",
          ].join(" ");
          const details = (
            <>
              <span className="billing-plan-name">
                {item.name}
                {eligible && <span className="choice-dot" aria-hidden="true" />}
              </span>
              <span className="plan-price">
                <strong>{item.price}</strong> <span>{item.period}</span>
              </span>
              <span className="billing-plan-renewal">{item.renewal}</span>
              {founder && (
                <span className="founder-offer">
                  Economize R$ 400 no 1º ano em relação ao plano anual
                </span>
              )}
              <span className="billing-plan-description">
                {item.description}
              </span>
              {founder && (
                <span className="founder-count">
                  {slots == null
                    ? "Oferta limitada a 20 escritórios"
                    : slots === 0
                      ? "Todas as vagas estão reservadas"
                      : slots === 1
                        ? "Última vaga disponível"
                        : slots + " de 20 vagas disponíveis"}
                </span>
              )}
              {eligible && (
                <span className="billing-plan-selection">
                  {selected
                    ? "Plano selecionado"
                    : founder && slots === 0
                      ? "Retomar reserva existente"
                      : "Selecionar plano"}
                </span>
              )}
            </>
          );
          return eligible ? (
            <button
              key={item.code}
              type="button"
              className={className}
              aria-pressed={selected}
              onClick={() => {
                setSelectedPlan(item.code);
                if (billingType === "UNDEFINED") setBillingType("PIX");
                setHasLegacy(false);
                setParts(1);
              }}
            >
              {details}
            </button>
          ) : (
            <article
              key={item.code}
              aria-label={item.name}
              className={className}
            >
              {details}
            </article>
          );
        })}
      </div>
    </>
  );
  return (
    <section className="panel billing-panel" aria-labelledby="billing-title">
      {trialState === "internal" ? (
        <div className="billing-heading">
          <h2 id="billing-title">Acesso interno da NEKA</h2>
          <p>
            Este escritório tem acesso permanente sem cobrança, com até cinco
            membros. As permissões da equipe continuam valendo.
          </p>
        </div>
      ) : active ? (
        <>
          <div className="billing-heading">
            <h2 id="billing-title">Assinatura ativa</h2>
            <p>
              Você pode comparar os preços abaixo sem alterar sua assinatura.
              Para revisar uma cobrança ou mudar a renovação,{" "}
              <a href="mailto:prismaa.agency@gmail.com">fale com o suporte</a>.
            </p>
          </div>
          {canManageBilling && (
            <details className="billing-help">
              <summary>Solicitar cancelamento da renovação</summary>
              <p>
                Confira se seu plano tem renovação automática. Para pedir o
                cancelamento, envie a solicitação pelo seu e-mail cadastrado e
                aguarde a confirmação do suporte. Abrir o e-mail não altera a
                assinatura.
              </p>
              <a
                href={
                  "mailto:prismaa.agency@gmail.com?subject=" +
                  encodeURIComponent("NEKA | Renovação") +
                  "&body=" +
                  encodeURIComponent(
                    "Quero desativar a renovação automática, se houver. Podem confirmar o recebimento e informar até quando terei acesso?",
                  )
                }
              >
                Preparar solicitação por e-mail
              </a>
            </details>
          )}
          {catalog}
        </>
      ) : subscriptionStatus !== "inactive" && !testing ? (
        <div className="billing-heading">
          <h2 id="billing-title">Verificação da assinatura</h2>
          {subscriptionStatus === "loading" ? (
            <p role="status">Consultando acesso…</p>
          ) : checkingAccess ? (
            <p role="status">Consultando tipo de acesso…</p>
          ) : (
            <>
              <p role="alert">
                {subscriptionStatus === "error"
                  ? "Não foi possível verificar a assinatura."
                  : "Não foi possível identificar o tipo de acesso do escritório."}
                <span data-nia-recovery="billing" />
              </p>
              {missingLinkNotice}
              <button
                type="button"
                className="text-button"
                onClick={() => void verifySubscription()}
              >
                Tentar novamente
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          {!checkoutResult && !review && (
            <>
              {catalog}
              {eligible && (
                <form
                  className="billing-payment"
                  onSubmit={(event) => {
                    event.preventDefault();
                    if (canSubmit) setReview(true);
                  }}
                >
                  <div>
                    <label
                      className="billing-document-field"
                      htmlFor="billing-customer-document"
                    >
                      <span>CPF ou CNPJ do titular da cobrança</span>
                      <input
                        id="billing-customer-document"
                        aria-describedby="document-note"
                        type="text"
                        autoComplete="off"
                        maxLength={18}
                        value={customerDocument}
                        onChange={(event) =>
                          setCustomerDocument(event.target.value)
                        }
                        placeholder="Digite o CPF ou CNPJ"
                      />
                    </label>
                    <small id="document-note">
                      {customerDocument && !validShape
                        ? "Use 11 dígitos para CPF ou 14 caracteres para CNPJ."
                        : "O Asaas usa este documento para identificar o pagador."}
                    </small>
                  </div>
                  <div>
                    <h3 id="payment-method">Forma de pagamento</h3>
                    <div
                      className="billing-payment-options"
                      role="group"
                      aria-labelledby="payment-method"
                    >
                      {methods
                        .filter((m) => m.code !== "UNDEFINED" || hasLegacy)
                        .map((method) => (
                          <button
                            key={method.code}
                            type="button"
                            className={
                              "billing-payment-option " +
                              (method.code === billingType ? "is-selected" : "")
                            }
                            aria-pressed={method.code === billingType}
                            onClick={() => setBillingType(method.code)}
                          >
                            {method.name}
                          </button>
                        ))}
                    </div>
                    {billingType === "CREDIT_CARD" ? (
                      <>
                        <p className="billing-notice">
                          {cardSandbox
                            ? "Ambiente de teste. Use somente dados fictícios na página do Asaas."
                            : "Informe os dados do cartão somente na página do Asaas. O preço é o mesmo em todas as formas de pagamento."}
                        </p>
                        {manual ? (
                          <>
                            <label className="billing-document-field">
                              Parcelas sem juros
                              <select
                                className="field-input"
                                value={parts}
                                onChange={(e) =>
                                  setParts(Number(e.target.value))
                                }
                              >
                                {Array.from({ length: 12 }, (_, i) => (
                                  <option value={i + 1} key={i}>
                                    {i === 0 ? "À vista" : i + 1 + " parcelas"}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <small>
                              {parts > 1 && plan && (
                                <>
                                  Estimativa de {previewParts(plan.code, parts)}
                                  .{" "}
                                </>
                              )}
                              Total de {plan?.price} sem acréscimo. Confira as
                              parcelas na fatura do Asaas. Renovação manual após
                              12 meses, sem débito automático.
                            </small>
                          </>
                        ) : selectedPlan === "monthly_launch" ? (
                          <small>
                            O plano mensal é recorrente. Sem parcelamento.
                          </small>
                        ) : (
                          <small>
                            Selecione o plano para conferir as condições.
                          </small>
                        )}
                      </>
                    ) : (
                      <small>
                        Você conclui o pagamento no ambiente do Asaas.
                        {cardAvailable &&
                          selectedPlan &&
                          selectedPlan !== "monthly_launch" &&
                          " Esta opção gera uma assinatura recorrente. Para pagar o ano sem renovação automática, escolha Cartão de crédito aqui na NEKA."}
                      </small>
                    )}
                  </div>
                  <div className="billing-bottom">
                    <p className="billing-security-note">
                      {!plan
                        ? "Selecione um plano para continuar."
                        : selectedPlan === "founder_annual" && slots === 0
                          ? "Continue apenas se o escritório já tiver uma reserva."
                          : "Você poderá revisar os dados antes de gerar a cobrança."}
                    </p>
                    <button
                      type="submit"
                      className="primary-button billing-submit"
                      disabled={!canSubmit}
                    >
                      Revisar assinatura <Icon name="arrow" size={15} />
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
          {review && plan && !checkoutResult && (
            <div className="billing-review">
              <h2 id="billing-title" tabIndex={-1} ref={focusHeading}>
                Revise sua assinatura
              </h2>
              <dl>
                {[
                  ["Escritório", organization?.name],
                  ["Plano", plan.name],
                  [
                    "Pagamento",
                    methods.find((m) => m.code === billingType)?.name,
                  ],
                  ...(manual
                    ? [
                        [
                          "Parcelas",
                          parts === 1 ? "À vista" : parts + "x sem juros",
                        ],
                      ]
                    : []),
                  [
                    "Renovação",
                    manual
                      ? "Manual após 12 meses, por R$ 997,00. Sem débito automático."
                      : plan.renewal,
                  ],
                  ...(manual && parts > 1
                    ? [
                        [
                          "Valor estimado das parcelas",
                          previewParts(plan.code, parts),
                        ],
                      ]
                    : []),
                  [plan.period, plan.price],
                ].map(([title, value]) => (
                  <div key={title}>
                    <dt>{title}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              <p>
                Ao confirmar, você solicita uma cobrança ao Asaas. O acesso é
                liberado após a confirmação do pagamento.
              </p>
              <p>
                Consulte os{" "}
                <a href="/termos.html" target="_blank" rel="noreferrer">
                  termos de uso
                </a>{" "}
                {manual
                  ? "para conferir as condições da contratação."
                  : "para saber como cancelar a renovação."}
              </p>
              <div className="billing-bottom">
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => {
                    checkoutMutation.reset();
                    setReview(false);
                  }}
                >
                  Editar escolha
                </button>
                <button
                  type="button"
                  className="primary-button"
                  disabled={!canSubmit}
                  onClick={confirm}
                >
                  {busy ? "Preparando cobrança…" : "Confirmar e gerar cobrança"}
                </button>
              </div>
            </div>
          )}
          {checkoutMutation.isError && (
            <div className="billing-feedback billing-error" role="alert">
              <strong>Não foi possível iniciar a contratação.</strong>
              <p>{checkoutHint(checkoutMutation.error.message)}</p>
              <span data-nia-recovery="billing" />
            </div>
          )}

          {checkoutResult && (
            <div
              className={
                paymentUrl
                  ? "billing-feedback billing-success"
                  : "billing-feedback billing-notice"
              }
              role="status"
            >
              <h2 id="billing-title" tabIndex={-1} ref={focusHeading}>
                Solicitação de assinatura criada.
              </h2>
              {paymentUrl && (
                <p>
                  Conclua o pagamento no Asaas. O acesso pago começa após a
                  confirmação.
                </p>
              )}
              {billingType === "CREDIT_CARD" && !manual && (
                <p>
                  R$ 59,90 no primeiro mês. Renovação automática de R$ 115,00
                  por mês.
                </p>
              )}
              {manual && plan && (
                <p>
                  {plan.name} · {plan.price} ·{" "}
                  {parts === 1 ? "À vista" : parts + "x sem juros"}. Renovação
                  manual após 12 meses.
                </p>
              )}

              {paymentUrl ? (
                <a
                  className="billing-payment-link"
                  href={paymentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Abrir cobrança no Asaas
                </a>
              ) : (
                <>
                  {missingLinkNotice}
                  <p>
                    Se já pagou, consulte a ativação da assinatura sem gerar
                    outra cobrança.
                  </p>
                  <button
                    type="button"
                    className="text-button"
                    disabled={checking}
                    onClick={() => void verifySubscription()}
                  >
                    {checking ? "Verificando ativação…" : "Verificar ativação"}
                  </button>
                  {check === "checked" && (
                    <p>Ainda não identificamos a ativação da assinatura.</p>
                  )}
                  {check === "error" && (
                    <p role="alert">
                      Não foi possível verificar a ativação. Tente novamente.
                      <span data-nia-recovery="billing" />
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
