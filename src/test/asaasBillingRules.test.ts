import { describe, expect, it } from "vitest";
import {
  classifyAsaasEvent,
  deriveSubscriptionTransition,
  endOfBrazilDueDate,
  isCurrentCyclePayment,
  isPaidAsaasPaymentStatus,
  toMinorUnits,
} from "../../supabase/functions/_shared/asaas-billing";

describe("regras de cobrança Asaas", () => {
  it("classifica eventos de pagamento e assinatura conhecidos", () => {
    expect(classifyAsaasEvent("PAYMENT_RECEIVED")).toBe("payment");
    expect(classifyAsaasEvent("PAYMENT_PARTIALLY_REFUNDED")).toBe("payment");
    expect(classifyAsaasEvent("SUBSCRIPTION_CREATED")).toBe("subscription");
    expect(classifyAsaasEvent("SUBSCRIPTION_INACTIVATED")).toBe("subscription");
    expect(classifyAsaasEvent("EVENTO_DESCONHECIDO")).toBe("ignored");
  });

  it("converte valores monetários para centavos sem ponto flutuante", () => {
    expect(toMinorUnits(297)).toBe(29700);
    expect(toMinorUnits(297.9)).toBe(29790);
    expect(toMinorUnits(0.1 + 0.2)).toBe(30);
    expect(toMinorUnits(-1)).toBeNull();
    expect(toMinorUnits(Number.NaN)).toBeNull();
    expect(toMinorUnits("297.00")).toBeNull();
  });

  it("valida data final no fuso de Brasília", () => {
    expect(endOfBrazilDueDate("2026-12-31")).toBe("2027-01-01T02:59:59.999Z");
    expect(endOfBrazilDueDate("2026-02-30")).toBeNull();
    expect(endOfBrazilDueDate("31/12/2026")).toBeNull();
  });

  it("não permite que cobrança de ciclo antigo altere o ciclo atual", () => {
    expect(
      isCurrentCyclePayment(
        "2026-11-25",
        "2026-11-25",
        "2026-11-27T03:00:00.000Z",
      ),
    ).toBe(false);
    expect(
      isCurrentCyclePayment(
        "2026-11-27",
        "2026-11-27",
        "2026-11-27T03:00:00.000Z",
      ),
    ).toBe(true);
  });

  it("reconhece apenas estados de pagamento efetivamente confirmado", () => {
    expect(isPaidAsaasPaymentStatus("CONFIRMED")).toBe(true);
    expect(isPaidAsaasPaymentStatus("RECEIVED")).toBe(true);
    expect(isPaidAsaasPaymentStatus("RECEIVED_IN_CASH")).toBe(true);
    expect(isPaidAsaasPaymentStatus("PENDING")).toBe(false);
    expect(isPaidAsaasPaymentStatus("OVERDUE")).toBe(false);
  });

  it("ativa somente com pagamento confirmado, assinatura ativa e período válido", () => {
    const result = deriveSubscriptionTransition({
      eventType: "PAYMENT_RECEIVED",
      eventKind: "payment",
      localStatus: "pending",
      currentPeriodStart: null,
      currentPeriodEnd: null,
      remoteSubscriptionStatus: "ACTIVE",
      remoteNextDueDate: "2026-12-27",
      paymentStatus: "RECEIVED",
      paymentDate: "2026-11-27",
      paymentDueDate: "2026-11-27",
      now: new Date("2026-11-27T15:00:00.000Z"),
    });
    expect(result.status).toBe("active");
    expect(result.current_period_end).toBe("2026-12-28T02:59:59.999Z");
  });

  it("não libera acesso apenas pela criação de assinatura", () => {
    const result = deriveSubscriptionTransition({
      eventType: "SUBSCRIPTION_CREATED",
      eventKind: "subscription",
      localStatus: "pending",
      currentPeriodStart: null,
      currentPeriodEnd: null,
      remoteSubscriptionStatus: "ACTIVE",
      remoteNextDueDate: "2026-12-27",
    });
    expect(result).toEqual({});
  });

  it("não suspende o ciclo atual por um evento de estorno de ciclo antigo", () => {
    const result = deriveSubscriptionTransition({
      eventType: "PAYMENT_REFUNDED",
      eventKind: "payment",
      localStatus: "active",
      currentPeriodStart: "2026-11-27T03:00:00.000Z",
      currentPeriodEnd: "2026-12-27T02:59:59.999Z",
      remoteSubscriptionStatus: "ACTIVE",
      remoteNextDueDate: "2026-12-27",
      paymentStatus: "REFUNDED",
      paymentDate: "2026-10-27",
      paymentDueDate: "2026-10-27",
      now: new Date("2026-11-27T15:00:00.000Z"),
    });
    expect(result).toEqual({});
  });

  it("não reativa uma assinatura suspensa apenas por evento de estorno parcial", () => {
    const result = deriveSubscriptionTransition({
      eventType: "PAYMENT_PARTIALLY_REFUNDED",
      eventKind: "payment",
      localStatus: "suspended",
      currentPeriodStart: "2026-11-27T03:00:00.000Z",
      currentPeriodEnd: "2026-12-27T02:59:59.999Z",
      remoteSubscriptionStatus: "ACTIVE",
      remoteNextDueDate: "2026-12-27",
      paymentStatus: "RECEIVED",
      paymentDate: "2026-11-27",
      paymentDueDate: "2026-11-27",
      now: new Date("2026-11-27T15:00:00.000Z"),
    });
    expect(result).toEqual({});
  });

  it("não reativa pagamento enquanto o chargeback continua aberto", () => {
    const result = deriveSubscriptionTransition({
      eventType: "PAYMENT_RECEIVED",
      eventKind: "payment",
      localStatus: "suspended",
      currentPeriodStart: "2026-11-27T03:00:00.000Z",
      currentPeriodEnd: "2026-12-27T02:59:59.999Z",
      remoteSubscriptionStatus: "ACTIVE",
      remoteNextDueDate: "2026-12-27",
      paymentStatus: "RECEIVED",
      paymentChargebackStatus: "IN_DISPUTE",
      paymentDate: "2026-11-27",
      paymentDueDate: "2026-11-27",
      now: new Date("2026-11-27T15:00:00.000Z"),
    });
    expect(result.status).toBe("suspended");
  });

  it("permite reativar após reversão confirmada do chargeback", () => {
    const result = deriveSubscriptionTransition({
      eventType: "PAYMENT_CHARGEBACK_REQUESTED",
      eventKind: "payment",
      localStatus: "suspended",
      currentPeriodStart: "2026-11-27T03:00:00.000Z",
      currentPeriodEnd: "2026-12-27T02:59:59.999Z",
      remoteSubscriptionStatus: "ACTIVE",
      remoteNextDueDate: "2026-12-27",
      paymentStatus: "RECEIVED",
      paymentChargebackStatus: "REVERSED",
      paymentDate: "2026-11-27",
      paymentDueDate: "2026-11-27",
      now: new Date("2026-11-27T15:00:00.000Z"),
    });
    expect(result.status).toBe("active");
  });

  it("suspende o ciclo atual por chargeback e não por estorno parcial", () => {
    const common = {
      eventKind: "payment" as const,
      localStatus: "active",
      currentPeriodStart: "2026-11-27T03:00:00.000Z",
      currentPeriodEnd: "2026-12-27T02:59:59.999Z",
      remoteSubscriptionStatus: "ACTIVE",
      remoteNextDueDate: "2026-12-27",
      paymentStatus: "RECEIVED",
      paymentDate: "2026-11-27",
      paymentDueDate: "2026-11-27",
      now: new Date("2026-11-27T15:00:00.000Z"),
    };
    expect(
      deriveSubscriptionTransition({
        ...common,
        eventType: "PAYMENT_CHARGEBACK_REQUESTED",
      }).status,
    ).toBe("suspended");
    expect(
      deriveSubscriptionTransition({
        ...common,
        eventType: "PAYMENT_PARTIALLY_REFUNDED",
      }),
    ).toEqual({});
  });
});
