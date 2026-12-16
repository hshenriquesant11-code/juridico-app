import { normalizeNpu } from "./number";

export type Link = { id: string; label: string; protocol?: string | null };
export type WatchLink = {
  case_id: string | null;
  npu: string | null;
  enabled: boolean;
};
export const eventTypes = [
  "Juntada",
  "Despacho",
  "Decisão",
  "Sentença",
  "Audiência",
  "Distribuição",
  "Recurso",
  "Remessa",
  "Arquivamento",
  "Outra movimentação",
];
export function identifyAlert(
  text: string,
  cases: Link[],
  watches: WatchLink[],
) {
  if (text.length > 32000)
    return { error: "Cole apenas o trecho com o número do processo." };
  const numbers = new Set<string>();
  for (const match of text.matchAll(
    /(?<![0-9])(?:\d{7}-\d{2}\.\d{4}\.\d\.\d{2}\.\d{4}|\d{20})(?![0-9])/g,
  )) {
    const num = normalizeNpu(match[0]);
    if (!num)
      return {
        error: "O texto contém um número CNJ inválido. Confira a fonte.",
      };
    numbers.add(num);
  }
  if (!numbers.size)
    return {
      error: "Não encontrei um número CNJ completo. Inclua os 20 dígitos.",
    };
  if (numbers.size !== 1)
    return { error: "Há mais de um processo. Confira um aviso por vez." };
  const npu = [...numbers][0];
  const ids = new Set(
    watches.filter((w) => w.enabled && w.npu === npu).map((w) => w.case_id),
  );
  const matches = cases.filter(
    (c) => ids.has(c.id) || normalizeNpu(c.protocol ?? "") === npu,
  );
  if (!matches.length)
    return {
      error:
        "Nenhum caso vinculado neste escritório. Confira o protocolo ou o acompanhamento do processo.",
    };
  if (matches.length !== 1)
    return {
      error:
        "O número está vinculado a mais de um caso. Revise os cadastros antes de salvar.",
    };
  return { npu, caseId: matches[0].id };
}
