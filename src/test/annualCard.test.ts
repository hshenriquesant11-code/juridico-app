import { it, expect } from "vitest";
import {
  annualInvoice,
  cardState,
} from "../../supabase/functions/_shared/annual-card";
const payments = Array.from({ length: 12 }, (_, i) => ({
  id: "pay_" + i,
  externalReference: "order",
  customer: "cust",
  billingType: "CREDIT_CARD",
  installment: "group",
  value: i === 11 ? 83.12 : 83.08,
  status: "CONFIRMED",
}));
const order = {
  payments,
  first: "pay_0",
  eventPayment: "pay_8",
  customer: "cust",
  group: "group",
  order: "order",
  count: 12,
  cents: 99700,
};
it("mantém o preço integral e evita enviar juros ou dados de cartão", () => {
  const bill = annualInvoice("cust", "order", 99700, 12, "2026-12-19", "Anual");
  expect(bill).toMatchObject({
    totalValue: 997,
    installmentCount: 12,
    billingType: "CREDIT_CARD",
  });
  expect(bill).not.toHaveProperty("value");
  expect(bill).not.toHaveProperty("creditCard");
  expect(
    annualInvoice("cust", "order", 59700, 1, "2026-12-19", "Fundador"),
  ).toMatchObject({ value: 597 });
  for (const n of [0, 13, 1.4])
    expect(() =>
      annualInvoice("cust", "order", 59700, n, "2026-12-19", "Anual"),
    ).toThrow();
});
it("entrega um período por lote pago e exige todas as parcelas", () => {
  expect(cardState(order)).toBe("paid");
  expect(
    cardState({
      ...order,
      payments: payments.map((p) => ({ ...p, value: 49.75 })),
      cents: 59700,
    }),
  ).toBe("paid");
  expect(() => cardState({ ...order, payments: payments.slice(1) })).toThrow();
  expect(() =>
    cardState({ ...order, payments: [payments[1], ...payments.slice(1)] }),
  ).toThrow();
  expect(() => cardState({ ...order, cents: 99701 })).toThrow();
  for (const change of [
    { customer: "other" },
    { installment: "wrong" },
    { subscription: "sub" },
    { externalReference: "another" },
    { billingType: "PIX" },
  ])
    expect(() =>
      cardState({
        ...order,
        payments: [{ ...payments[0], ...change }, ...payments.slice(1)],
      }),
    ).toThrow();
});
it.each([
  ["PENDING", "pending"],
  ["AUTHORIZED", "pending"],
  ["REFUNDED", "review"],
  ["CHARGEBACK_REQUESTED", "review"],
])("impede liberação em %s", (status, expected) => {
  expect(
    cardState({
      ...order,
      payments: [{ ...payments[0], status }, ...payments.slice(1)],
    }),
  ).toBe(expected);
});
