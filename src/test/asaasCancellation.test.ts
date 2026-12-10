import { describe, expect, it } from "vitest";
import {
  deriveSubscriptionTransition,
  type SubscriptionTransitionInput,
} from "../../supabase/functions/_shared/asaas-billing";
const base: SubscriptionTransitionInput = {
  eventType: "SUBSCRIPTION_DELETED",
  eventKind: "subscription",
  localStatus: "active",
  currentPeriodStart: "2026-12-01T00:00:00Z",
  currentPeriodEnd: "2027-01-01T00:00:00Z",
  remoteSubscriptionStatus: "INACTIVE",
  remoteNextDueDate: null,
  now: new Date("2026-12-10T00:00:00Z"),
};
describe("cancelamento e periodo pago", () => {
  it("preserva acesso ao periodo vigente", () =>
    expect(deriveSubscriptionTransition(base)).toMatchObject({
      status: "canceled",
      cancel_at_period_end: true,
    }));
  it.each([
    { localStatus: "pending" },
    { currentPeriodEnd: "2026-12-09T00:00:00Z" },
    { currentPeriodStart: "2026-12-11T00:00:00Z" },
  ])("nao concede periodo sem direito vigente %j", (change) =>
    expect(
      deriveSubscriptionTransition({ ...base, ...change }).cancel_at_period_end,
    ).toBe(false),
  );
  it("mantem suspensao", () =>
    expect(
      deriveSubscriptionTransition({ ...base, localStatus: "suspended" })
        .status,
    ).toBe("suspended"));
  it("processa estorno mesmo quando provedor esta inativo", () =>
    expect(
      deriveSubscriptionTransition({
        ...base,
        eventKind: "payment",
        eventType: "PAYMENT_REFUNDED",
        paymentStatus: "REFUNDED",
        paymentDate: "2026-12-05",
      }).status,
    ).toBe("suspended"));
});
