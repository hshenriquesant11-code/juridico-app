export type EntryKind = "fee" | "income" | "expense";
export const kindLabels = {
  fee: "Honorários",
  income: "Outra receita",
  expense: "Despesa",
};
export type FinanceEntry = {
  id: string;
  kind: EntryKind;
  description: string;
  amount_minor: number;
  due_on: string;
  installment: number;
  installments: number;
  settled: boolean;
};

export function splitEntry(
  org: string,
  series: string,
  kind: EntryKind,
  description: string,
  amount: string,
  due: string,
  count: number,
) {
  const match = /^(\d{1,8})(?:[,.](\d{1,2}))?$/.exec(amount.trim());
  if (!match)
    throw new Error(
      "Informe o valor total, por exemplo 1.250,50 sem o ponto de milhar.",
    );
  const cents =
    Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 60 ||
    cents < count ||
    cents > 2147483647
  )
    throw new Error(
      "Confira o total e a quantidade de parcelas. Cada parcela precisa ter ao menos um centavo.",
    );
  const start = new Date(due + "T00:00:00Z");
  if (
    !Number.isFinite(start.getTime()) ||
    start.toISOString().slice(0, 10) !== due ||
    due < "2000-01-01"
  )
    throw new Error("Informe um vencimento válido.");
  if (!description.trim() || description.trim().length > 160)
    throw new Error("Descreva o lançamento em até 160 caracteres.");
  return Array.from({ length: count }, (_, i) => {
    const end = new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + i + 1, 0),
    );
    end.setUTCDate(Math.min(start.getUTCDate(), end.getUTCDate()));
    const date = end.toISOString().slice(0, 10);
    if (date > "2199-12-31")
      throw new Error("O último vencimento ultrapassa o período permitido.");
    return {
      organization_id: org,
      series_id: series,
      kind,
      description: description.trim(),
      installment: i + 1,
      installments: count,
      amount_minor: Math.floor(cents / count) + Number(i < cents % count),
      due_on: date,
    };
  });
}
