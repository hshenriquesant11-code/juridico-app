import { chronology } from "./chronology";
import { reading } from "./reading";
import { indexSource, linkSources, type Link, type Point } from "./argumentMap";
import { fold } from "./niaSummary";
import { answer, type Passage } from "./niaInsights";
import type { Report } from "./niaReader";
import { pageTexts, processNumbers } from "./reviewText";

export const letters = "ABCDEF";
export type Evidence = { source: number; point: Point };
export type Source = { report: Report; name: string };
export type Pair = { a: number; b: number; items: Link[]; count: number };
type Cluster = { topic: string; quotes: Evidence[] };
export type Dossier = {
  timeline: ReturnType<typeof chronology>;
  pairs: Pair[];
  clusters: Cluster[];
  partial: boolean;
  unverified: boolean;
  blocked: boolean;
};
export function sameNumbers(sets: Set<string>[]) {
  const known = sets.filter((s) => s.size);
  return (
    known.length < 2 ||
    [...known[0]].some((id) => known.every((set) => set.has(id)))
  );
}
export function caseNumbers(report: Report) {
  return new Set(processNumbers(report).keys());
}
export function dossier(texts: string[][]): Dossier {
  const indexed = texts.map(indexSource);
  const ids = indexed.map((p) => new Set(p.numbers.keys()));
  const result: Dossier = {
    timeline: { rows: [], partial: false },
    pairs: [],
    clusters: [],
    partial: indexed.some((p) => p.truncated || p.omitted),
    unverified: ids.some((s) => s.size !== 1),
    blocked: !sameNumbers(ids),
  };
  if (result.blocked) return result;
  result.timeline = chronology(texts);
  // Group by the same explicit reference or legal expression. A chain of different
  // pairwise similarities alone does not establish a shared topic across files.
  const themes = new Map<string, Map<number, Point>>();
  indexed.forEach(({ points }, source) => {
    for (const point of points) {
      for (const topic of [
        ...point.refs,
        ...point.terms.filter((t) => t.includes(" ")),
      ]) {
        const entries = themes.get(topic) ?? new Map<number, Point>();
        if (!entries.has(source)) entries.set(source, point);
        themes.set(topic, entries);
      }
    }
  });
  for (const [topic, entries] of themes) {
    if (entries.size < 3) continue;
    result.clusters.push({
      topic,
      quotes: [...entries].map(([source, point]) => ({ source, point })),
    });
  }
  result.clusters.sort((a, b) => b.quotes.length - a.quotes.length);
  if (result.clusters.length > 20) {
    result.clusters.length = 20;
    result.partial = true;
  }
  for (let a = 0; a < indexed.length; a++)
    for (let b = a + 1; b < indexed.length; b++) {
      const { links, limited } = linkSources(indexed[a], indexed[b]);
      const priority = (l: Link) =>
        l.kind.includes("diferentes") || l.kind === "Possível oposição" ? 1 : 0;
      links.sort((x, y) => priority(y) - priority(x) || y.score - x.score);
      if (limited || links.length > 12) result.partial = true;
      result.pairs.push({
        a,
        b,
        count: links.length,
        items: links.slice(0, 12),
      });
    }
  return result;
}

export type Focus = { terms: string[]; intent: string; target?: number };
export type Match = Passage & { source: number };
export type Turn = {
  question: string;
  focus: Focus;
  follow: boolean;
  matches: Match[];
  invalid: boolean;
};
const ignore = new Set(
  "como onde quem que qual quais sobre esta este esse essa estes essas isso disso disto dela dele seu seus sua suas aquele anterior mesmo mesma assunto ponto tema caso aqui agora tambem para pela pelo com das dos nos nas uma aos aos tem ser era foi sao estao diz dizem consta constam aparece aparecem falou falou menciona mencionam mencionado mencionada mencionados pergunte quero saber diga dizer mostra mostrar mostre mostrar diga explique explica verificar confira mais detalhes conte informe me meu minha favor documento documentos arquivo arquivos pdf pdfs quanto houve segundo texto trechos partes todos todas outro outros outras desse deste dessa desta respeito relacao entre pontos preciso devo mesmo acima processo indica parecem".split(
    " ",
  ),
);
const intents = [
  [
    /\b(fazer|providencias?|exigido|solicitado|exigencias?|apresentar|cumprir|exige|solicitou)\b/,
    "providência",
    /\b(apresent\w*|determin\w*|intim\w*|comprov\w*|junt\w*|manifeste\w*|dever\w*|exig\w*|sob pena)\b/,
  ],
  [
    /\b(negado|negada|indeferido|indeferida|negou|indeferiu|negativa)\b/,
    "negativa",
    /\b(indefiro|indeferid[oa]|nego|nao defiro|rejeito|improcedente|negad[oa])\b/,
  ],
  [
    /\b(partes|envolvidos)\b/,
    "partes",
    /\b(autor|reu|requerente|requerido|exequente|executado|contratante|contratada)\b/,
  ],
  [
    /\b(pedidos?|requer\w*|pleite\w*|pediu)\b/,
    "pedido",
    /\b(requer\w*|pleite\w*|pedido|postula|pugna|pede|pretende)\b/,
  ],
  [
    /\b(provas?|evidencias?|comprova\w*|comprovantes?|comprovou)\b/,
    "prova",
    /\b(prova\w*|recibo\w*|extrato\w*|laudo\w*|peric\w*|testemunh\w*|comprov\w*|documento\w*|atestado\w*|recebido)\b/,
  ],
  [
    /\b(defesa|contest\w*|contrapontos?|rebat\w*|impugna\w*|refut\w*)\b/,
    "defesa",
    /\b(defesa|contest\w*|impugn\w*|nego\w*|nega\w*|refut\w*|discord\w*|nao houve|nao reconhe\w*)\b/,
  ],
  [
    /\b(decisao|decisoes|decid\w*|sentenca|juiz|resultado|julgamento|dispositivo|julgou|deferiu|decidido|deferido|acolhido)\b/,
    "decisão",
    /\b(juiz|decisao|sentenca|julgo|procedente|improcedente|anulo|extingo|revogo|acordam|dou (?:parcial )?provimento|condeno|decid\w*|determino|homologo|defiro|indefiro|nego|acolho|concedo|rejeito)\b/,
  ],
  [
    /\b(valores?|valor|quanto custa|montantes?|quantia)\b/,
    "valor",
    /r\$|\b(reais|valor\w*|pagamento|multa|honorarios|custas|quantia)\b/,
  ],
  [
    /\b(prazos?|dias|vence|vencimento)\b/,
    "prazo",
    /\b(prazo\w*|dias?|\d+ horas?|meses|vencimento|ate o dia)\b/,
  ],
  [
    /\b(quando|datas?)\b/,
    "data",
    /\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d+ de [a-z]+/,
  ],
  [
    /\b(condicoes|condicao|ressalvas?|excecoes)\b/,
    "ressalva",
    /\b(salvo|exceto|desde que|sob pena|se houver|em parte|parcialmente)\b/,
  ],
  [
    /\b(alega\w*|teses?|argumentos?)\b/,
    "alegação",
    /\b(aleg\w*|sustent\w*|afirma\w*|narra\w*|aduz|argument\w*|defende|informa)\b/,
  ],
] as const;
export function resolveFocus(question: string, previous?: Focus) {
  const q = fold(question).slice(0, 240);
  const ref = /\b(?:pdf|arquivo|documento)\s+([a-z]|\d{1,2})\b/.exec(q)?.[1];
  const request = intents.find(([ask]) => ask.test(q));
  const terms = [
    ...new Set(
      (q.match(/[a-z0-9]{3,}/g) ?? []).filter(
        (t) => !ignore.has(t) && !intents.some(([ask]) => ask.test(t)),
      ),
    ),
  ].slice(0, 8);
  const continuation =
    /^(?:e |ja |tambem |quanto a )|\b(isso|disso|desse|dessa|mesmo|mesma|anterior|dele|dela|nesse|nessa|a respeito)\b/.test(
      q,
    );
  const follow =
    !!previous && (continuation || (!terms.length && !!(ref || request)));
  const target = ref
    ? /\d/.test(ref)
      ? Number(ref) - 1
      : ref.charCodeAt(0) - 97
    : follow &&
        !terms.length &&
        !/\b(todos|todas|outros|outro|outras)\b/.test(q)
      ? previous?.target
      : undefined;
  const focus: Focus = {
    terms: follow && previous && !terms.length ? previous.terms : terms,
    intent:
      request?.[1] ?? (follow && !terms.length ? (previous?.intent ?? "") : ""),
    target,
  };
  return { focus, follow: follow && !terms.length };
}
const aliases = [
  [
    /\b(?:jornada extraordinaria|horas? (?:extras?|extraordinarias?))\b/g,
    "horas extras",
  ],
  [/\b(?:beneficio de prestacao continuada|bpc(?:[ /-]loas)?|loas)\b/g, "bpc"],
  [
    /\b(?:aposentadoria por invalidez|aposentadoria por incapacidade permanente)\b/g,
    "aposentadoria invalidez",
  ],
  [/\b(?:danos? extrapatrimoniais|dano extrapatrimonial)\b/g, "dano moral"],
  [/\b(?:abalo moral|danos? mora(?:l|is))\b/g, "dano moral"],
  [
    /\b(?:relacao de emprego|vinculo (?:de emprego|empregaticio))\b/g,
    "vinculo empregaticio",
  ],
  [
    /\b(?:auxilio[ -]doenca|auxilio por incapacidade temporaria)\b/g,
    "auxilio doenca",
  ],
] as const;
function normalize(s: string) {
  let text = fold(s);
  for (const [rx, term] of aliases) text = text.replace(rx, term);
  return text;
}
export function querySession(
  question: string,
  docs: { texts: string[]; name: string }[],
  previous?: Focus,
): Turn {
  const { focus, follow } = resolveFocus(normalize(question), previous);
  const invalid = focus.target !== undefined && !docs[focus.target];
  const turn: Turn = { question, focus, follow, invalid, matches: [] };
  if (invalid) return turn;
  const test = intents.find(([, label]) => label === focus.intent)?.[2];
  const wanted = focus.terms.map((t) =>
    t.length > 4 ? t.replace(/s$/, "") : t,
  );
  for (const [source, doc] of docs.entries()) {
    if (focus.target !== undefined && focus.target !== source) continue;
    const matches: Match[] = [];
    // Fall back to the single-file question vocabulary when the query is generic.
    if (!wanted.length && !test) {
      const report: Report = {
        texts: doc.texts,
        pages: [],
        thin: [],
        skipped: [],
        failed: [],
      };
      turn.matches.push(
        ...answer(question, report)
          .slice(0, 2)
          .map((m) => ({ ...m, source })),
      );
      continue;
    }
    const named =
      focus.intent === "defesa" &&
      /\b(defesa|contestacao)\b/.test(fold(doc.name).replace(/_/g, " "));
    doc.texts.forEach((raw, i) => {
      const sentences = raw
        .replace(/\s+/g, " ")
        .trim()
        .split(/(?<=[!?;])\s+|(?<=\.)\s+(?=[A-ZÁÉÍÓÚÇÃÔ])/u);
      let preceding = "";
      for (const sentence of sentences) {
        for (let pos = 0; pos < sentence.length; pos += 680) {
          const part = sentence.slice(pos, pos + 680);
          const normalized = normalize(part);
          const hits = wanted.filter((t) => normalized.includes(t)).length;
          const judicial =
            focus.intent === "decisão" || focus.intent === "negativa";
          const act = focus.intent === "providência";
          if (judicial || act) {
            const signal = reading(part);
            if (
              (judicial &&
                (!signal.ruling ||
                  (focus.intent === "negativa" && !signal.refused))) ||
              (act && !signal.measure)
            ) {
              preceding = part;
              continue;
            }
          }
          const near =
            !!wanted.length &&
            !hits &&
            !!test &&
            test.test(normalized) &&
            /\b(?:esse pedido|tal pedido|o referido|nesse ponto|quanto a isso|quanto a este|essa pretensao|nesse sentido)\b|^(?:indefiro|defiro|rejeito|acolho)(?: o pedido)?[.?!;]?$/.test(
              normalized,
            ) &&
            wanted.every((t) => normalize(preceding).includes(t)) &&
            !/\b(?:ementa|jurisprudencia|precedente)\b/.test(
              normalize(preceding),
            );
          if (
            (!wanted.length ||
              hits >= Math.ceil(wanted.length * 0.67) ||
              near) &&
            (!test || test.test(normalized) || named || judicial || act)
          ) {
            const score =
              hits * 5 + (test?.test(normalized) ? 4 : 0) + (near ? 2 : 0);
            const text =
              (near ? preceding + " " : "") +
              (pos ? "…" : "") +
              part +
              (pos + 680 < sentence.length ? "…" : "");
            if (
              (matches.length < 3 || score > matches[2].score) &&
              !matches.some((m) => m.text === text)
            ) {
              matches.push({ source, page: i + 1, text, score });
              matches.sort((a, b) => b.score - a.score);
              if (matches.length > 3) matches.pop();
            }
          }
          preceding = part;
        }
      }
    });
    turn.matches.push(...matches);
  }
  turn.matches.sort((a, b) => b.score - a.score);
  return turn;
}
export function sessionInput(sources: Source[]) {
  return sources.map((s) => ({ name: s.name, texts: pageTexts(s.report) }));
}
