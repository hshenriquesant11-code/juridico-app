import { describe, expect, it } from "vitest";
import {
  deriveSubscriptionTransition,
  findNextUnpaidPaymentDueDate,
} from "../../supabase/functions/_shared/asaas-billing";

describe("vencimento do próximo ciclo de assinatura Asaas", () => {
  it("usa a próxima cobrança mensal pendente, não o nextDueDate posterior da assinatura", () => {
    const result = findNextUnpaidPaymentDueDate(
      [
        { id: "current", status: "RECEIVED", dueDate: "2026-11-30" },
        { id: "next", status: "PENDING", dueDate: "2026-12-30" },
        { id: "later", status: "PENDING", dueDate: "2027-01-30" },
      ],
      "current",
      "2026-11-30",
    );

    expect(result).toBe("2026-12-30");
  });

  it("usa o próximo vencimento anual pendente", () => {
    const result = findNextUnpaidPaymentDueDate(
      [
        { id: "annual-paid", status: "RECEIVED", dueDate: "2026-11-30" },
        { id: "annual-next", status: "PENDING", dueDate: "2027-11-30" },
      ],
      "annual-paid",
      "2026-11-30",
    );

    expect(result).toBe("2027-11-30");
  });

  it("ignora a cobrança atual, cobranças pagas e vencimentos anteriores à data paga", () => {
    const result = findNextUnpaidPaymentDueDate(
      [
        { id: "current", status: "RECEIVED", dueDate: "2026-11-30" },
        { id: "already-paid", status: "RECEIVED", dueDate: "2026-12-10" },
        { id: "older-overdue", status: "OVERDUE", dueDate: "2026-11-29" },
        { id: "next", status: "PENDING", dueDate: "2026-12-30" },
      ],
      "current",
      "2026-11-30",
    );

    expect(result).toBe("2026-12-30");
  });

  it("retorna null quando não há próximo vencimento pendente válido", () => {
    const result = findNextUnpaidPaymentDueDate(
      [
        { id: "current", status: "RECEIVED", dueDate: "2026-11-30" },
        { id: "other", status: "RECEIVED", dueDate: "2026-12-30" },
        { id: "canceled", status: "CANCELED", dueDate: "2027-01-30" },
      ],
      "current",
      "2026-11-30",
    );

    expect(result).toBeNull();
  });

  it("prefere o vencimento da próxima cobrança gerada ao nextDueDate da assinatura", () => {
    const transition = deriveSubscriptionTransition({
      eventType: "PAYMENT_RECEIVED",
      eventKind: "payment",
      localStatus: "pending",
      currentPeriodStart: null,
      currentPeriodEnd: null,
      remoteSubscriptionStatus: "ACTIVE",
      remoteNextDueDate: "2027-01-30",
      nextUnpaidPaymentDueDate: "2026-12-30",
      paymentStatus: "RECEIVED",
      paymentDate: "2026-11-30",
      paymentDueDate: "2026-11-30",
    });

    expect(transition.current_period_start).toBe("2026-11-30T03:00:00.000Z");
    expect(transition.current_period_end).toBe("2026-12-31T02:59:59.999Z");
    expect(transition.status).toBe("active");
  });

  it("retorna null para data de pagamento inválida para permitir o fallback da assinatura", () => {
    expect(
      findNextUnpaidPaymentDueDate(
        [{ id: "next", status: "PENDING", dueDate: "2026-12-30" }],
        "current",
        null,
      ),
    ).toBeNull();
  });
});
