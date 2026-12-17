import { it, expect } from "vitest";
import {
  cardLink,
  cardEnvironment,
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

it("retém estornos parciais em qualquer parcela e distingue pedido cancelado", () => {
  for (const status of ["DONE", "PENDING", "CANCELLED", "UNRECOGNIZED"]) {
    const updated = payments.map((p, i) =>
      i === 7
        ? {
            ...p,
            refunds: [{ status: "CANCELLED" }, { status }],
          }
        : p,
    );
    expect(cardState({ ...order, payments: updated })).toBe(
      status === "CANCELLED" ? "paid" : "review",
    );
  }
});
it("trata a venda à vista como uma única compra sem assinatura", () => {
  const single = { ...payments[0], installment: null, value: 997 };
  const bill = {
    ...order,
    payments: [single],
    count: 1,
    group: null,
    eventPayment: single.id,
  };
  expect(cardState(bill)).toBe("paid");
  expect(
    cardState({
      ...bill,
      payments: [{ ...single, chargeback: { status: "REQUESTED" } }],
    }),
  ).toBe("review");
  expect(
    cardState({ ...bill, payments: [{ ...single, status: "REFUNDED" }] }),
  ).toBe("review");
  expect(() =>
    cardState({ ...bill, payments: [{ ...single, customer: "wrong" }] }),
  ).toThrow();
});

it("aceita somente a combinação exata de domínio, projeto e ambiente", () => {
  const stage = "https://ypmyhdozqneuchtvhygm.supabase.co";
  const app = "https://app.nekajuridico.com.br";
  const live = "https://hseympfpcqcygdygiafj.supabase.co";
  const preview = "https://neka-staging.pages.dev";
  expect(cardEnvironment(live, "production", app)).toBe("production");
  expect(cardEnvironment(stage, "sandbox", preview)).toBe("sandbox");
  for (const origin of [
    null,
    "http://localhost:5173",
    app + ".example.org",
    preview,
  ])
    expect(cardEnvironment(live, "production", origin)).toBeNull();
  expect(cardEnvironment(stage, "production", app)).toBeNull();
  expect(cardEnvironment(live, "sandbox", preview)).toBeNull();
  expect(cardEnvironment(live, undefined, app)).toBeNull();
});
it("não mistura fatura de teste e produção", () => {
  const live = "https://www.asaas.com/i/test_012-3";
  const stage = "https://sandbox.asaas.com/i/test_012-3";
  expect(cardLink(live, "production")).toBe(live);
  expect(cardLink(stage, "sandbox")).toBe(stage);
  expect(cardLink(live, "sandbox")).toBeNull();
  for (const url of [
    stage,
    live + "?next=other",
    "https://www.asaas.com.evil.test/i/abc",
    "https://www.asaas.com@evil.test/i/abc",
    "http://www.asaas.com/i/abc",
    null,
  ])
    expect(cardLink(url, "production")).toBeNull();
});
