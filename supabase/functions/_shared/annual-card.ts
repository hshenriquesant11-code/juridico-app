export interface CardPayment {
  id: string;
  customer: string;
  billingType?: string | null;
  value: number;
  status: string;
  installment?: string | null;
  installmentNumber?: number | null;
  subscription?: string | null;
  externalReference?: string | null;
  deleted?: boolean;
  chargeback?: { status?: string | null } | null;
  refunds?: Array<{ status?: string | null }> | null;
  invoiceUrl?: string | null;
}
export function annualInvoice(
  customer: string,
  order: string,
  cents: number,
  count: number,
  dueDate: string,
  description: string,
) {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 12 ||
    !Number.isSafeInteger(cents) ||
    cents < 1
  )
    throw Error("Parcelamento inválido");
  return {
    customer,
    externalReference: order,
    billingType: "CREDIT_CARD",
    description,
    dueDate,
    ...(count === 1
      ? { value: cents / 100 }
      : { totalValue: cents / 100, installmentCount: count }),
  };
}
// A partial refund can coexist with a confirmed charge. Only a cancelled
// request can be disregarded. An open refund or dispute requires review.
export function needsCardReview(payment: CardPayment) {
  return Boolean(
    payment.deleted ||
    payment.chargeback?.status ||
    payment.refunds?.some((refund) => refund.status !== "CANCELLED") ||
    /REFUND|CHARGEBACK|DELETED|CANCELED|CANCELLED/.test(payment.status),
  );
}

export function cardState(input: {
  payments: CardPayment[];
  order: string;
  customer: string;
  group: string | null;
  first: string;
  eventPayment: string;
  count: number;
  cents: number;
}) {
  const {
    payments,
    customer,
    order,
    group,
    first,
    count,
    cents,
    eventPayment,
  } = input;
  if (
    count < 1 ||
    count > 12 ||
    !Number.isInteger(count) ||
    !Number.isSafeInteger(cents) ||
    !customer ||
    !first ||
    !order ||
    payments.length !== count ||
    new Set(payments.map((x) => x.id)).size !== count ||
    !payments.some((x) => x.id === eventPayment) ||
    !payments.some((x) => x.id === first) ||
    count > 1 !== !!group
  )
    throw Error("Lote incompleto");
  let sum = 0;
  for (const p of payments) {
    if (
      !p.id ||
      p.billingType !== "CREDIT_CARD" ||
      p.customer !== customer ||
      p.externalReference !== order ||
      p.subscription ||
      (p.installment ?? null) !== group ||
      !Number.isFinite(p.value) ||
      p.value <= 0 ||
      Math.abs(p.value * 100 - Math.round(p.value * 100)) > 0.0001
    )
      throw Error("Parcela divergente");
    sum += Math.round(p.value * 100);
  }
  if (cents !== sum) throw Error("Total divergente");
  if (payments.some(needsCardReview)) return "review";
  if (payments.every((x) => ["RECEIVED", "CONFIRMED"].includes(x.status)))
    return "paid";
  return "pending";
}

export function cardEnvironment(
  project: string,
  environment: string | undefined,
  origin: string | null,
) {
  if (
    environment === "sandbox" &&
    project === "https://ypmyhdozqneuchtvhygm.supabase.co" &&
    origin === "https://neka-staging.pages.dev"
  )
    return "sandbox";
  if (
    environment === "production" &&
    project === "https://hseympfpcqcygdygiafj.supabase.co" &&
    origin === "https://app.nekajuridico.com.br"
  )
    return "production";
  return null;
}

export function cardLink(
  url: string | null | undefined,
  env: "sandbox" | "production" | null,
) {
  if (!env || !url) return null;
  const valid =
    env === "sandbox"
      ? /^https:\/\/sandbox[.]asaas[.]com\/i\/[a-zA-Z0-9_-]+$/
      : /^https:\/\/(?:www[.])?asaas[.]com\/i\/[a-zA-Z0-9_-]+$/;
  return valid.test(url) ? url : null;
}
