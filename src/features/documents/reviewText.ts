import { reading } from "./reading";
import { fold } from "./niaSummary";
import type { Report } from "./niaReader";

export type Extract = { page: number; text: string };
export function pageTexts(r: Report) {
  return r.texts ?? r.pages.map((h) => h.map((x) => x.text).join(" "));
}
function* passages(report: Report) {
  let page = 0;
  for (const raw of pageTexts(report)) {
    page++;
    const sentences = raw
      .replace(/\s+/gu, " ")
      .trim()
      .split(/(?<=[!?;])\s+|(?<=\.)\s+(?=[A-ZÁÉÍÓÚÇÃÔ0-9])/u);
    for (const sentence of sentences) {
      for (let pos = 0; pos < sentence.length; pos += 700)
        yield { page, text: sentence.slice(pos, pos + 700) };
    }
  }
}
const checks = [
  [
    "Pedido da parte",
    /\b(?:requer(?:em|eu)?|pleiteia|postula|pugna|solicita|pede)\b/,
    "Confira se existe decisão posterior sobre esse pedido.",
  ],
  [
    "Decisão mencionada",
    /\b(?:defiro|indefiro|julgo|condeno|homologo|decido|nego provimento|dou provimento|acolho|rejeito|concedo|improcedente|procedente|deferido|indeferido)\b/,
    "Confira o dispositivo, o alcance e a quem se aplica.",
  ],
  [
    "Providência",
    /\b(?:intime[m]?|cite[m]?|determino|devera[o]?|apresente[m]?|junte[m]?|manifeste[m]?|cumpra|oficie|expeca|apresentar|notifique|comprove|cumpra-se)\b/,
    "Identifique o responsável e o ato solicitado.",
  ],
  [
    "Prazo ou data",
    /\b(?:prazo[s]?|dias? uteis|vencimento|audiencia|\d+\s{0,4}(?:\(\w+\)\s{0,4})?(?:dias?|horas?|meses)|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2} de [a-z]+ de \d{4})\b/,
    "Confira a data de referência e o marco inicial na fonte oficial.",
  ],
  [
    "Valor",
    /r\$\s{0,4}\d|\b(?:reais|honorarios|custas|multa|indenizacao)\b/,
    "Confira o valor, a finalidade e quem deve pagar.",
  ],
  [
    "Ressalva ou condição",
    /\b(?:caso nao|sob pena|salvo|exceto|desde que|condicionad[oa]|se houver|se nao|na hipotese|ressalvad[ao]|parcialmente|em parte)\b/,
    "Leia a condição antes de interpretar o efeito do trecho.",
  ],
  [
    "Negação",
    /\b(?:nao|nunca|sem|vedad[oa]|dispensad[oa]|indefiro|indeferido|improcedente|nego|rejeito)\b/,
    "Confira o que foi negado, dispensado ou excluído.",
  ],
  [
    "Citação ou histórico",
    /\b(?:jurisprudencia|precedente|ementa|transcrevo|alega|sustenta|relatorio|segundo a parte)\b/,
    "Esse trecho pode reproduzir outra decisão ou uma alegação.",
  ],
] as const;
export const categories = checks.map(([label]) => label);
export function interpret(text: string) {
  const value = fold(text);
  return checks
    .filter(([, rx]) => rx.test(value))
    .map(([label, , tip]) => ({ label, tip }));
}
export function evidence(report: Report, category: string) {
  const rows: Extract[] = [];
  let total = 0;
  const pattern = checks.find(([label]) => label === category)?.[1];
  for (const row of passages(report)) {
    const val = fold(row.text);
    if (category === "Providência" && !reading(row.text).measure) continue;
    if (pattern ? pattern.test(val) : checks.some(([, r]) => r.test(val))) {
      total++;
      if (rows.length < 500) rows.push(row);
    }
  }
  return { rows, total };
}
export function processNumbers(report: Report) {
  const found = new Map<string, Extract>();
  for (const [i, text] of pageTexts(report).entries()) {
    for (const match of text.matchAll(
      /\b\d{7}\s{0,4}[-–]?\s{0,4}\d{2}\s{0,4}\.?\s{0,4}\d{4}\s{0,4}\.?\s{0,4}\d\s{0,4}\.?\s{0,4}\d{2}\s{0,4}\.?\s{0,4}\d{4}\b/g,
    )) {
      const digits = match[0].replace(/\D/g, "");
      if (!found.has(digits))
        found.set(digits, { page: i + 1, text: match[0] });
    }
  }
  return found;
}
export function crossCheck(report: Report, ref: string | null) {
  const found = processNumbers(report),
    id = (ref ?? "").replace(/\D/g, "");
  if (id.length !== 20)
    return {
      found,
      note: "Sem número CNJ completo no cadastro para comparar.",
    };
  if (!found.size)
    return {
      found,
      note: "Não localizei um número CNJ no texto lido. Confira o original.",
    };
  const hit = found.get(id);
  return {
    found,
    note: hit
      ? "Número do cadastro localizado na pág. " +
        hit.page +
        (found.size > 1 ? ". Há outros números citados." : ".")
      : "O número cadastrado não corresponde aos números encontrados. Confira o vínculo antes de agir.",
  };
}
export type Change = {
  kind: "Incluído" | "Retirado" | "Alterado" | "Deslocado";
  before?: Extract;
  after?: Extract;
};
function split(r: Report) {
  const rows: Extract[] = [];
  for (const row of passages(r)) {
    if (rows.length >= 40000)
      throw new Error(
        "Divida o PDF em partes menores para comparar todo o conteúdo.",
      );
    rows.push(row);
  }
  return rows;
}
// Consume repeated sentences in order. Keep exact matches separate from approximate edits.
export function compare(a: Report, b: Report) {
  const old = split(a),
    fresh = split(b);
  const positions = new Map<string, number[]>();
  for (let i = fresh.length - 1; i >= 0; i--) {
    const key = fresh[i].text;
    const indices = positions.get(key) ?? [];
    indices.push(i);
    positions.set(key, indices);
  }
  const used = new Set<number>(),
    pairs = new Map<number, number>();
  old.forEach((row, i) => {
    const j = positions.get(row.text)?.pop();
    if (j !== undefined) {
      pairs.set(i, j);
      used.add(j);
    }
  });
  // Reserve unique numeric edits before the bounded fuzzy search. An inserted
  // section can push the edited sentence well beyond the next six candidates.
  function signatures(
    rows: Extract[],
    skip: Set<number> | Map<number, number>,
  ) {
    const keys = new Map<string, number>();
    rows.forEach(({ text }, i) => {
      if (skip.has(i) || !/\d/.test(text)) return;
      const value = fold(text);
      const key = value.replace(
        /\b(?:(?:clausula|artigo|art\.?|item|paragrafo)\s+)?\d+(?:[.,/-]\d+)*/g,
        (v) => (/^\d/.test(v) ? "#" : v),
      );
      if (key === value || !/[a-z]{3}/.test(key)) return;
      keys.set(key, keys.has(key) ? -1 : i);
    });
    return keys;
  }
  const candidates = signatures(fresh, used);
  const edits = new Map<number, number>();
  for (const [key, i] of signatures(old, pairs)) {
    const j = candidates.get(key);
    if (i >= 0 && j !== undefined && j >= 0) {
      edits.set(i, j);
      used.add(j);
    }
  }
  const changes: Change[] = [];
  const available = fresh.map((_, i) => i).filter((i) => !used.has(i));
  let cursor = 0,
    furthest = -1;
  for (const [i, before] of old.entries()) {
    const same = pairs.get(i);
    if (same !== undefined) {
      if (same < furthest || before.page !== fresh[same].page)
        changes.push({ kind: "Deslocado", before, after: fresh[same] });
      furthest = Math.max(furthest, same);
      continue;
    }
    const edit = edits.get(i);
    if (edit !== undefined) {
      changes.push({ kind: "Alterado", before, after: fresh[edit] });
      continue;
    }
    while (cursor < available.length && used.has(available[cursor])) cursor++;
    const words = new Set(fold(before.text).match(/[a-z0-9]+/g) ?? []);
    let best = -1,
      score = 0.44;
    for (let k = cursor; k < Math.min(cursor + 6, available.length); k++) {
      const j = available[k];
      if (used.has(j)) continue;
      const other = new Set(fold(fresh[j].text).match(/[a-z0-9]+/g) ?? []);
      let common = 0;
      for (const word of words) if (other.has(word)) common++;
      const similarity = (2 * common) / Math.max(1, words.size + other.size);
      if (similarity > score) {
        score = similarity;
        best = j;
      }
    }
    if (best >= 0) {
      used.add(best);
      changes.push({ kind: "Alterado", before, after: fresh[best] });
    } else changes.push({ kind: "Retirado", before });
  }
  for (const j of available)
    if (!used.has(j)) changes.push({ kind: "Incluído", after: fresh[j] });
  return changes;
}
export function marked(text: string, other: string) {
  const a = text.split(/(\s+)/),
    b = other.split(/(\s+)/);
  let i = 0,
    end = 0;
  while (i < a.length && a[i] === b[i]) i++;
  while (
    end < Math.min(a.length, b.length) - i &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  return [
    a.slice(0, i).join(""),
    a.slice(i, a.length - end).join(""),
    a.slice(a.length - end).join(""),
  ];
}
