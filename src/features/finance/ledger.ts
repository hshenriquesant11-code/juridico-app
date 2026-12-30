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

export function settlementContext(row: FinanceEntry) {
  return `${row.description} · ${kindLabels[row.kind]} · Parcela ${row.installment}/${row.installments} · Vencimento ${row.due_on.split("-").reverse().join("/")}`;
}

export function settlementLabel(row: FinanceEntry) {
  return `${row.settled ? "Desfazer baixa" : "Dar baixa"}: ${settlementContext(row)}`;
}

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
    throw new Error("Digite o total sem o ponto de milhar, como 1250,50.");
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

export function validMonth(value: string | null): value is string {
  return !!value && /^(20|21)\d{2}-(0[1-9]|1[0-2])$/.test(value);
}

export function financePeriod(month: string) {
  if (!validMonth(month)) throw new Error("Mês inválido.");
  const start = month + "-01";
  const next = new Date(start + "T00:00:00Z");
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { start, end: next.toISOString().slice(0, 10) };
}
