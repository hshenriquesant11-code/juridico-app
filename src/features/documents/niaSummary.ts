export function fold(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

const patterns = [
  [
    "Decisões",
    /\b(?:julgo|decido|defiro|indefiro|acolho|condeno|homologo|determino|resolvo|nego provimento|dou provimento|concedo|improcedente|procedente|dispositivo|acordam)\b/,
  ],
  [
    "Providências",
    /\b(?:intimem?|notifiquem?|cite|citem|apresente[m]?|juntar|junte[m]?|comprove[m]?|manifestar|manifestem?|devera[o]?|requer|providencie|expeca|cumpra|comparecer|sob pena)\b/,
  ],
  [
    "Prazos e datas",
    /\b(?:prazos?|dias? uteis|vencimento|audiencia|pericia|horas?|\d+\s*(?:\(\w+\)\s*)?(?:dias?|meses|anos)|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2} de [a-z]+ de \d{4})\b/,
  ],
  [
    "Valores",
    /r\$\s*\d|\b(?:honorarios|custas|multa|indenizacao|reais|pagamento)\b/,
  ],
  [
    "Identificação",
    /\b(?:processo|autos|requerente|requerido|autor|reu|exequente|executado|recorrente|recorrido|comarca|vara|tribunal|intimacao|sentenca|contrato)\b/,
  ],
] as const;
export const filters = patterns.map(([label]) => label);
export type Hit = {
  page: number;
  text: string;
  labels: string[];
  score: number;
};
export function selectPage(text: string, page: number) {
  const normalized = text.replace(/\s+/g, " ").trim();
  const parts = normalized.split(/(?<=[!?;])\s+|(?<=\.)\s+(?=[A-ZÁÉÍÓÚÇÃÔ])/u);
  const hits: Hit[] = [];
  for (const part of parts) {
    // Bound individual excerpts even when the PDF has no punctuation.
    for (let i = 0; i < part.length; i += 600) {
      const fragment = part.slice(i, i + 600);
      const value = fold(fragment);
      const labels = patterns
        .filter(
          ([label, regex]) =>
            regex.test(value) &&
            !(
              label === "Providências" &&
              /\bnao\s+(?:se\s+)?(?:intimem?|notifiquem?|citem?|apresent\w*|junt\w*|comprov\w*|manifest\w*|deverao?|providencie|expeca|cumpra|comparec\w*)\b/.test(
                value,
              )
            ),
        )
        .map(([label]) => label);
      if (!labels.length && (hits.length >= 2 || fragment.length < 12))
        continue;
      const score = labels.reduce(
        (n, label) => n + [9, 7, 6, 4, 3][filters.indexOf(label)],
        0,
      );
      hits.push({
        page,
        text: (i ? "…" : "") + fragment + (i + 600 < part.length ? "…" : ""),
        labels,
        score,
      });
    }
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 12);
}
export function summarize(pages: Hit[][]) {
  const all = pages.flat();
  const seen = new Set<string>();
  const selected: Hit[] = [];
  function pick(h?: Hit) {
    if (!h || seen.has(h.text)) return;
    selected.push(h);
    seen.add(h.text);
  }
  const ranked = all
    .slice()
    .sort((a, b) => b.score - a.score || b.page - a.page);
  for (const label of filters)
    pick(ranked.find((h) => h.labels.includes(label) && !seen.has(h.text)));
  const used = new Set(selected.map((h) => h.page));
  for (const h of ranked) {
    if (selected.length >= 8) break;
    if (!used.has(h.page) && !seen.has(h.text)) {
      pick(h);
      used.add(h.page);
    }
  }
  for (const h of ranked) {
    if (selected.length >= 8) break;
    pick(h);
  }
  return selected.sort((a, b) => a.page - b.page);
}
