export type AsaasEventKind = "payment" | "subscription" | "ignored";

const PAYMENT_EVENTS = new Set([
  "PAYMENT_CREATED",
  "PAYMENT_AWAITING_RISK_ANALYSIS",
  "PAYMENT_APPROVED_BY_RISK_ANALYSIS",
  "PAYMENT_REPROVED_BY_RISK_ANALYSIS",
  "PAYMENT_AUTHORIZED",
  "PAYMENT_UPDATED",
  "PAYMENT_CONFIRMED",
  "PAYMENT_RECEIVED",
  "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED",
  "PAYMENT_ANTICIPATED",
  "PAYMENT_OVERDUE",
  "PAYMENT_DELETED",
  "PAYMENT_RESTORED",
  "PAYMENT_REFUNDED",
  "PAYMENT_PARTIALLY_REFUNDED",
  "PAYMENT_REFUND_IN_PROGRESS",
  "PAYMENT_REFUND_DENIED",
  "PAYMENT_RECEIVED_IN_CASH_UNDONE",
  "PAYMENT_CHARGEBACK_REQUESTED",
  "PAYMENT_CHARGEBACK_DISPUTE",
  "PAYMENT_AWAITING_CHARGEBACK_REVERSAL",
  "PAYMENT_DUNNING_REQUESTED",
  "PAYMENT_DUNNING_RECEIVED",
  "PAYMENT_BANK_SLIP_CANCELLED",
  "PAYMENT_BANK_SLIP_VIEWED",
  "PAYMENT_CHECKOUT_VIEWED",
  "PAYMENT_SPLIT_CANCELLED",
  "PAYMENT_SPLIT_DIVERGENCE_BLOCK",
  "PAYMENT_SPLIT_DIVERGENCE_BLOCK_FINISHED",
  "PAYMENT_SPLIT_DONE",
]);

const SUBSCRIPTION_EVENTS = new Set([
  "SUBSCRIPTION_CREATED",
  "SUBSCRIPTION_UPDATED",
  "SUBSCRIPTION_INACTIVATED",
  "SUBSCRIPTION_DELETED",
]);

export function classifyAsaasEvent(eventType: string): AsaasEventKind {
  if (PAYMENT_EVENTS.has(eventType)) return "payment";
  if (SUBSCRIPTION_EVENTS.has(eventType)) return "subscription";
  return "ignored";
}

export function toMinorUnits(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return null;
  }
  const result = Math.round(value * 100 + Number.EPSILON);
  return Number.isSafeInteger(result) ? result : null;
}

export function parseAsaasDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null;
  }
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return value;
}

export function endOfBrazilDueDate(value: unknown): string | null {
  const date = parseAsaasDate(value);
  return date ? new Date(`${date}T23:59:59.999-03:00`).toISOString() : null;
}

export function startOfBrazilDate(value: unknown): string | null {
  const date = parseAsaasDate(value);
  return date ? new Date(`${date}T00:00:00.000-03:00`).toISOString() : null;
}

export function isCurrentCyclePayment(
  paymentDate: unknown,
  dueDate: unknown,
  currentPeriodStart: string | null,
): boolean {
  if (!currentPeriodStart) return true;
  const referenceDate = parseAsaasDate(paymentDate) ?? parseAsaasDate(dueDate);
  if (!referenceDate) return false;
  return referenceDate >= currentPeriodStart.slice(0, 10);
}

export interface ScheduledAsaasPayment {
  id: string;
  status: string;
  dueDate?: string | null;
}

export function findNextUnpaidPaymentDueDate(
  payments: ScheduledAsaasPayment[],
  currentPaymentId: string,
  paidDate: unknown,
): string | null {
  const paidDateValue = parseAsaasDate(paidDate);
  if (!paidDateValue) return null;

  const nextDueDates = payments
    .filter((payment) => payment.id !== currentPaymentId)
    .filter((payment) =>
      ["PENDING", "OVERDUE"].includes(payment.status.toUpperCase()),
    )
    .map((payment) => parseAsaasDate(payment.dueDate))
    .filter((date): date is string => date !== null && date > paidDateValue)
    .sort();

  return nextDueDates[0] ?? null;
}
export function isPaidAsaasPaymentStatus(status: string): boolean {
  return ["CONFIRMED", "RECEIVED", "RECEIVED_IN_CASH"].includes(status);
}

export function isCurrentPeriodExpired(
  currentPeriodEnd: string | null,
  now: Date,
): boolean {
  if (!currentPeriodEnd) return true;
  const end = Date.parse(currentPeriodEnd);
  return !Number.isFinite(end) || end <= now.getTime();
}

// A later invoice can already exist when the introductory price changes.
// Only an expired, unpaid cycle may take this path. Never use it for credit.
export function isOverdueIntroInvoice(input: {
  event: string;
  status: string;
  localStatus: string;
  due: string | null;
  end: string | null;
  initialMinor: number;
  renewalMinor: number;
  originalMinor: number | null;
  now?: number;
}) {
  const dueEnd = endOfBrazilDueDate(input.due);
  return (
    input.event === "PAYMENT_OVERDUE" &&
    input.status === "OVERDUE" &&
    (input.localStatus === "active" || input.localStatus === "past_due") &&
    !!input.end &&
    !!dueEnd &&
    Date.parse(input.end) === Date.parse(dueEnd) &&
    Date.parse(input.end) <= (input.now ?? Date.now()) &&
    Number.isSafeInteger(input.initialMinor) &&
    input.initialMinor > 0 &&
    Number.isSafeInteger(input.renewalMinor) &&
    input.renewalMinor > input.initialMinor &&
    input.originalMinor === input.initialMinor
  );
}

export interface SubscriptionTransitionInput {
  eventType: string;
  eventKind: AsaasEventKind;
  localStatus: string;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  remoteSubscriptionStatus: string | null;
  remoteNextDueDate: string | null;
  nextUnpaidPaymentDueDate?: string | null;
  paymentStatus?: string | null;
  paymentChargebackStatus?: string | null;
  paymentDate?: string | null;
  paymentDueDate?: string | null;
  now?: Date;
}

export function deriveSubscriptionTransition(
  input: SubscriptionTransitionInput,
): Record<string, unknown> {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();
  const remoteStatus = input.remoteSubscriptionStatus ?? "";

  if (input.eventKind === "subscription" && remoteStatus === "EXPIRED") {
    return {
      status: "expired",
      cancel_at_period_end: false,
      canceled_at: nowIso,
    };
  }

  if (
    input.eventKind === "subscription" &&
    (remoteStatus === "INACTIVE" ||
      input.eventType === "SUBSCRIPTION_INACTIVATED" ||
      input.eventType === "SUBSCRIPTION_DELETED")
  ) {
    return {
      status: input.localStatus === "suspended" ? "suspended" : "canceled",
      cancel_at_period_end:
        ["active", "past_due", "canceled"].includes(input.localStatus) &&
        input.currentPeriodStart !== null &&
        Number.isFinite(Date.parse(input.currentPeriodStart)) &&
        Date.parse(input.currentPeriodStart) <= now.getTime() &&
        !isCurrentPeriodExpired(input.currentPeriodEnd, now),
      canceled_at: nowIso,
    };
  }

  if (input.eventKind === "subscription") {
    // A live subscription record alone is not proof that its first invoice was paid.
    return {};
  }

  if (input.eventKind !== "payment") return {};

  const currentCycle = isCurrentCyclePayment(
    input.paymentDate,
    input.paymentDueDate,
    input.currentPeriodStart,
  );
  if (!currentCycle) return {};

  const chargebackStatus = input.paymentChargebackStatus?.toUpperCase() ?? null;
  const chargebackIsNotReversed = Boolean(
    chargebackStatus && chargebackStatus !== "REVERSED",
  );
  const chargebackEvent = [
    "PAYMENT_CHARGEBACK_REQUESTED",
    "PAYMENT_CHARGEBACK_DISPUTE",
    "PAYMENT_AWAITING_CHARGEBACK_REVERSAL",
  ].includes(input.eventType);

  if (
    chargebackIsNotReversed ||
    (chargebackEvent && !chargebackStatus) ||
    input.eventType === "PAYMENT_RECEIVED_IN_CASH_UNDONE"
  ) {
    return { status: "suspended", updated_at: nowIso };
  }

  if (
    input.eventType === "PAYMENT_REFUNDED" &&
    input.paymentStatus === "REFUNDED"
  ) {
    return { status: "suspended", updated_at: nowIso };
  }

  // A partial refund or a refund request in progress is recorded in the payment
  // history, but does not automatically revoke an entire subscription period.
  const paymentWasConfirmed = [
    "PAYMENT_CONFIRMED",
    "PAYMENT_RECEIVED",
  ].includes(input.eventType);
  if (input.eventType === "PAYMENT_AWAITING_CHARGEBACK_REVERSAL") {
    // Keep access suspended until Asaas subsequently confirms/receives the payment.
    return chargebackStatus === "REVERSED"
      ? {}
      : { status: "suspended", updated_at: nowIso };
  }
  const chargebackWasReversed =
    chargebackStatus === "REVERSED" &&
    ["PAYMENT_CHARGEBACK_REQUESTED", "PAYMENT_CHARGEBACK_DISPUTE"].includes(
      input.eventType,
    );
  if (
    isPaidAsaasPaymentStatus(input.paymentStatus ?? "") &&
    (paymentWasConfirmed || chargebackWasReversed)
  ) {
    const effectiveNextDueDate =
      input.nextUnpaidPaymentDueDate ?? input.remoteNextDueDate;
    const periodEnd = endOfBrazilDueDate(effectiveNextDueDate);
    const periodStart = startOfBrazilDate(input.paymentDate);
    if (
      input.remoteSubscriptionStatus === "ACTIVE" &&
      periodStart &&
      periodEnd
    ) {
      return {
        status: "active",
        current_period_start: periodStart,
        current_period_end: periodEnd,
        canceled_at: null,
        cancel_at_period_end: false,
        updated_at: nowIso,
      };
    }
    return {};
  }

  if (
    input.paymentStatus === "OVERDUE" &&
    isCurrentPeriodExpired(input.currentPeriodEnd, now)
  ) {
    return { status: "past_due", updated_at: nowIso };
  }

  if (
    input.eventType === "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED" &&
    isCurrentPeriodExpired(input.currentPeriodEnd, now)
  ) {
    return { status: "past_due", updated_at: nowIso };
  }

  return {};
}
