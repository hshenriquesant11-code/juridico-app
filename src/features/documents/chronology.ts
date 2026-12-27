import { fold } from "./niaSummary";
import { buildMap, type Link, type Point } from "./argumentMap";
import { reading } from "./reading";
import type { Clip } from "./processMemory";

const months =
  "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro"
    .split(" ")
    .map(fold);
const events = [
  ["Audiência", /\baudiencia/],
  ["Intimação", /\b(?:intimacao|intimad|intime|notific)/],
  ["Protocolo", /\b(?:protocol|ajuiz|distribui)/],
  [
    "Pagamento",
    /\b(?:pagamento|pagou|quitacao|recibo|transferencia|deposito|pago|paga)\b/,
  ],
  ["Contrato", /\b(?:contrato|assinatura|firmad|celebrad)/],
  ["Decisão", /\b(?:decisao|sentenca|acordao|julgo|defiro|indefiro)\b/],
  ["Providência", /\b(?:devera|prazo|juntar|apresentar|manifestar|providenc)/],
] as const;
type Occurrence = {
  day: string;
  source: number;
  page: number;
  text: string;
  topic: string;
};
export function chronology(files: string[][]) {
  const rows: Occurrence[] = [];
  let partial = false;
  files.forEach((pages, source) => {
    let count = 0;
    for (const [i, raw] of pages.entries()) {
      if (count >= 300) {
        partial = true;
        break;
      }
      const parts = raw.replace(/\s+/g, " ").split(/(?<=[!?;.] )/u);
      for (const part of parts) {
        if (count >= 300) {
          partial = true;
          break;
        }
        if (!/\d/.test(part)) continue;
        for (const m of part.matchAll(
          /\b(\d{1,2})(?:([./-])(\d{1,2})\2| de ([a-zç]+) de )((?:18|19|20|21)\d{2})\b/giu,
        )) {
          const d = Number(m[1]),
            month = m[3] ? Number(m[3]) : months.indexOf(fold(m[4])) + 1,
            y = Number(m[5]);
          if (
            month < 1 ||
            month > 12 ||
            d < 1 ||
            d > new Date(Date.UTC(y, month, 0)).getUTCDate()
          )
            continue;
          const pos = m.index ?? 0;
          const text = part
            .slice(Math.max(0, pos - 175), pos + m[0].length + 175)
            .trim();
          const value = fold(text);
          const topics = events
            .filter(([, rx]) => rx.test(value))
            .map(([name]) => name);
          rows.push({
            source,
            page: i + 1,
            day: [
              y,
              String(month).padStart(2, "0"),
              String(d).padStart(2, "0"),
            ].join("-"),
            text,
            topic: topics.join(" · ") || "Data mencionada",
          });
          if (++count >= 300) {
            partial = true;
            break;
          }
        }
      }
    }
  });
  return { rows: rows.sort((a, b) => a.day.localeCompare(b.day)), partial };
}
export function signal(kind: Link["kind"]) {
  return kind.includes("diferentes") || kind === "Possível oposição"
    ? "Informação divergente"
    : "Possível interpretação";
}
export function classify(p: Point) {
  const r = reading(p.text);
  if (r.ruling) return "Decisão a conferir";
  if (p.roles.includes("Decisão mencionada") && r.contextual)
    return "Menção indireta";
  return p.roles.join(" · ");
}
export function revisit(saved: Clip[], pins: Clip[]) {
  const changes = [];
  for (const a of saved)
    for (const b of pins) {
      if (fold(a.text.trim()) === fold(b.text.trim())) continue;
      const result = buildMap([a.text], [b.text]);
      const link = result.links[0];
      if (link) changes.push({ a, b, kind: link.kind, prompt: link.prompt });
    }
  return changes.sort(
    (x, y) =>
      Number(signal(y.kind) === "Informação divergente") -
      Number(signal(x.kind) === "Informação divergente"),
  );
}
