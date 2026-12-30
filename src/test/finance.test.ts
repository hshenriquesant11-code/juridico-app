import { describe, it, expect } from "vitest";
import {
  settlementContext,
  settlementLabel,
  splitEntry,
  type FinanceEntry,
} from "../features/finance/ledger";
describe("Parcelamento do escritório", () => {
  const entries = (amount: string, due: string, count: number) =>
    splitEntry("office", "series", "fee", "Honorários", amount, due, count);
  it("preserva os centavos e o dia original após fevereiro", () => {
    const rows = entries("100,01", "2028-01-31", 3);
    expect(rows.map((r) => r.amount_minor)).toEqual([3334, 3334, 3333]);
    expect(rows.map((r) => r.due_on)).toEqual([
      "2028-01-31",
      "2028-02-29",
      "2028-03-31",
    ]);
  });
  it.each([
    ["0", "2027-01-01", 1],
    ["0,01", "2027-01-01", 2],
    ["1", "2027-02-31", 1],
    ["1,234", "2027-01-01", 1],
    ["100", "2199-12-01", 2],
  ] as const)("rejeita entrada inválida %s %s %i", (value, date, count) =>
    expect(() => entries(value, date, count)).toThrow(),
  );
});

describe("Identificação dos lançamentos financeiros", () => {
  const first: FinanceEntry = {
    id: "first",
    kind: "fee",
    description: "Contrato",
    amount_minor: 15000,
    due_on: "2028-01-31",
    installment: 1,
    installments: 2,
    settled: false,
  };

  it("distingue parcelas de mesma descrição e seus vencimentos", () => {
    const second = {
      ...first,
      id: "second",
      due_on: "2028-02-29",
      installment: 2,
    };
    expect(settlementLabel(first)).toBe(
      "Dar baixa: Contrato · Honorários · Parcela 1/2 · Vencimento 31/01/2028",
    );
    expect(settlementLabel(second)).toBe(
      "Dar baixa: Contrato · Honorários · Parcela 2/2 · Vencimento 29/02/2028",
    );
  });

  it("descreve a ação inversa e mantém o contexto para a confirmação", () => {
    const paid = { ...first, settled: true, kind: "expense" } as const;
    expect(settlementLabel(paid)).toBe(
      "Desfazer baixa: Contrato · Despesa · Parcela 1/2 · Vencimento 31/01/2028",
    );
    expect(settlementContext(paid)).toBe(
      "Contrato · Despesa · Parcela 1/2 · Vencimento 31/01/2028",
    );
  });
});
