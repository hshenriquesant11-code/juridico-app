import { reading } from "./reading";
import { fold } from "./niaSummary";
import { processNumbers } from "./reviewText";

const roles = [
  [
    "Contraponto",
    /\b(?:impugn\w*|contest[ao]\w*|refut\w*|nega(?:m|ram)?|negou|discord\w*|controverte|nao (?:reconhece|houve|comprovou|procede|restou|ha|existe))\b/,
  ],
  [
    "Pedido",
    /\b(?:requer(?:em|eu)?|pleiteia\w*|postula\w*|pugna|solicita|pede|reivindica)\b/,
  ],
  [
    "Alegação",
    /\b(?:nao (?:contesta|impugna|nega)|aleg[ao]\w*|relata\w*|narra\w*|aduz|sustenta\w*|argumenta\w*|afirma\w*|defende\w*|assevera|quitou|pagou|em aberto|inadimplente|nao (?:foi )?pag[ao]|depositou|adimpliu|declara\w*|entende|informa)\b/,
  ],
  [
    "Decisão mencionada",
    /\b(?:julgo|julgou|defiro|deferiu|indefiro|indeferiu|decido|condeno|determino|acolho|rejeito|homologo|concedo|nego provimento|dou provimento|improcedente|procedente|deferido|indeferido)\b/,
  ],
  [
    "Prova citada",
    /\b(?:laudos?|recibos?|recebid[ao] em|extratos?|atestados?|comprovantes?|pericia\w*|testemunha\w*|depoimentos?|perito|documentos? (?:de id|anexo\w*|juntado\w*)|demonstr\w*|comprov\w*|evidencia\w*|juntou|certidao|nota fiscal)\b/,
  ],
  [
    "Fundamento",
    /\b(?:porque|pois|visto que|uma vez que|com (?:base|fundamento)|nos termos|conforme|tendo em vista|em razao|diante d\w+|segundo|artigo|art\.|lei n|sumula|precedente|jurisprudencia)/,
  ],
] as const;
type Role = (typeof roles)[number][0];
export type Point = {
  doc: "A" | "B";
  page: number;
  text: string;
  roles: Role[];
  caveats: string[];
  terms: string[];
  refs: string[];
  values: string[];
  dates: string[];
  referenceMonth?: string;
  paymentDate?: string;
  paymentState?: "open" | "paid";
};
const questions = {
  "Negativa de oposição":
    "Confira o que deixou de ser contestado e se há ressalvas. Não presuma concordância com os demais pontos.",
  "Meses de referência diferentes":
    "A data do pagamento coincide, mas as competências mencionadas são diferentes. Confira a qual parcela corresponde o comprovante.",
  "Valores diferentes":
    "Os valores se referem à mesma verba, parcela e data de cálculo?",
  "Datas diferentes":
    "As datas se referem ao mesmo fato ou a etapas distintas?",
  "Possível oposição":
    "Confira o alcance da negativa e se os dois trechos tratam do mesmo fato e período.",
  "Pedido e menção indireta":
    "O trecho aparece em relato, citação ou pedido. Localize o dispositivo correspondente antes de atribuir um resultado a este processo.",
  "Pedido e decisão":
    "O dispositivo trata de todo o pedido ou apenas de parte dele?",
  "Referência comum":
    "Confira se a referência identifica a mesma peça e se o conteúdo citado corresponde ao original.",
  "Prova e argumento":
    "Qual parte do argumento o documento citado sustenta e o que ainda precisa de prova?",
  "Fundamento e argumento":
    "O fundamento citado se aplica às condições descritas no outro trecho?",
  "Tema em comum":
    "Verifique se a mesma expressão é usada no mesmo sentido nas duas passagens.",
};
export type Link = {
  left: Point;
  right: Point;
  kind: keyof typeof questions;
  shared: string[];
  prompt: string;
  score: number;
};
const ignore = new Set(
  "para sobre entre pelo pela pelos pelas esse essa este esta como assim quanto onde quando diante mesmo mesma autos autor autora reu requerida requerido parte partes processo presente caso pedido pedidos requer requerem conforme prova provas documento documentos prova alegacao sustenta alega afirma impugna nega contesta informa reconhecimento houve sendo seja foram sera ainda tambem todos todas qualquer portanto apenas qual quais tudo fato fatos data valor dias direito acao termos pag pagina razao demonstrado existe nos termos visto dos das com que contra nao restou deve mais ante alem devido".split(
    " ",
  ),
);
const topics: [RegExp, string][] = [
  [
    /\b(?:vinculo (?:de emprego|empregaticio)|relacao (?:empregaticia|de emprego))\b/g,
    "vínculo de emprego",
  ],
  [
    /\b(?:dano[s]? mora(?:l|is)|abalo moral|dano extrapatrimonial)\b/g,
    "dano moral",
  ],
  [
    /\b(?:horas? (?:extras?|extraordinarias?)|jornada extraordinaria)\b/g,
    "horas extras",
  ],
  [
    /\b(?:aposentadoria por invalidez|aposentadoria por incapacidade permanente)\b/g,
    "incapacidade permanente",
  ],
  [
    /\b(?:auxilio[ -]doenca|auxilio por incapacidade temporaria)\b/g,
    "incapacidade temporária",
  ],
  [/\b(?:pensao alimenticia|prestacao alimenticia)\b/g, "pensão alimentícia"],
  [
    /\b(?:gratuidade (?:da |de )?justica|justica gratuita)\b/g,
    "justiça gratuita",
  ],
];
function terms(value: string) {
  const result = new Set<string>();
  for (const [expr, label] of topics)
    value = value.replace(expr, () => {
      result.add(label);
      return " ";
    });
  for (const word of value.match(/[a-z]{4,}/g) ?? [])
    if (!ignore.has(word)) result.add(word.replace(/([aeou])s$/, "$1"));
  return [...result].slice(0, 48);
}
function references(text: string) {
  const refs = new Set<string>();
  for (const match of text.matchAll(
    /\b(id|evento|movimento|mov|fls|anexo|doc)\.?\s*(?:n[º°.]?\s*)?[:#-]?\s*([0-9a-f]*\d[0-9a-f]*)\b/g,
  )) {
    refs.add(
      (match[1] === "mov" ? "movimento" : match[1] === "id" ? "ID" : match[1]) +
        " " +
        match[2],
    );
  }
  // Require the code as well as the article number, which may recur in unrelated laws.
  for (const match of text.matchAll(
    /\bart(?:igo)?\.?\s*(\d+(?:\.\d+)*)[º°o]?\s*(?:,?\s*(?:inciso\s+)?[ivxlcdm]+\s*,?)?\s*(?:d[oa]\s+)?(cpc|cc|cpp|cp|clt|cf|cdc)\b/g,
  )) {
    refs.add("art. " + match[1] + " " + match[2].toUpperCase());
  }
  for (const match of text.matchAll(
    /\blei\s+(?:n[º°.]?\s*)?(\d+(?:\.\d+)*\/\d{2,4})\b/g,
  ))
    refs.add("Lei " + match[1]);
  return [...refs];
}
function payment(text: string) {
  const open =
    /\b(?:inadimplente|em aberto|nao (?:foi )?(?:pag[ao]|pagou|quitou|quitad[ao])|sem pagamento)\b/.test(
      text,
    );
  const paid =
    /\b(?:quitou|quitad[ao]|pagou|pag[ao]|recebid[ao] em|adimpliu|depositou)\b/.test(
      text,
    );
  if (
    !open &&
    !paid &&
    !/\b(?:recibo|pagamento|comprovante|aluguel|parcela)\b/.test(text)
  )
    return {};
  const months =
    "(janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)";
  const referenceMonth = text.match(
    new RegExp(
      "\\b(?:aluguel|parcela|competencia|mes|mensalidade|salario|referente) (?:a |de )?" +
        months +
        "\\b",
    ),
  )?.[1];
  const paymentDate = text.match(
    new RegExp(
      "\\b(?:em|no dia) (\\d{1,2} de " + months + "(?: de \\d{4})?)\\b",
    ),
  )?.[1];
  return {
    paymentState: open
      ? ("open" as const)
      : paid
        ? ("paid" as const)
        : undefined,
    referenceMonth,
    paymentDate,
  };
}
function extract(texts: string[], doc: Point["doc"]) {
  const points: Point[] = [];
  const seen = new Set<string>();
  let omitted = false;
  for (const [i, raw] of texts.entries()) {
    const sentences = raw
      .replace(/\s+/g, " ")
      .trim()
      .split(
        /(?<=[!?;])\s+|(?<!\b(?:art|fls|dr|sr|dra|sra|pág|n|id)\.)(?<=\.)\s+(?=[A-ZÁÉÍÓÚÇÃÔ0-9])/iu,
      );
    for (const text of sentences) {
      if (text.length < 10) continue;
      if (text.length > 900) omitted = true;
      const value = fold(text.slice(0, 900));
      if (seen.has(value)) continue;
      const nonDispute =
        /\bnao (?:impugna|contesta|nega|discorda|refuta)\b/.test(value);
      const found = roles
        .filter(
          ([role, rx]) =>
            !(role === "Contraponto" && nonDispute) && rx.test(value),
        )
        .map(([name]) => name);
      if (!found.length) continue;
      if (points.length >= 1600) return { points, truncated: true, omitted };
      seen.add(value);
      const caveats: string[] = [];
      if (
        /\b(nao|sem|nega|negou|nunca|indefiro|indeferiu|indeferido|rejeito|improcedente|inexistencia|ausencia)\b/.test(
          value,
        )
      )
        caveats.push("Negação");
      if (
        /\b(salvo|exceto|desde que|caso|se houver|parcialmente|em parte|sob pena|condicionad[ao])\b/.test(
          value,
        )
      )
        caveats.push("Condição ou ressalva");
      if (
        /[“”"]|\b(ementa|precedente|citacao|relatorio|transcrevo|jurisprudencia)\b/.test(
          value,
        )
      )
        caveats.push("Possível citação");
      if (nonDispute) caveats.push("Ausência de oposição mencionada");
      if (text.length > 900) caveats.push("Trecho recortado");
      const scope = value;
      const info = payment(scope);
      const keywords = terms(scope);
      if (info.paymentDate && info.paymentState === "paid")
        keywords.push("pagamento em " + info.paymentDate);
      points.push({
        ...info,
        doc,
        page: i + 1,
        text: text.slice(0, 900),
        roles: found,
        caveats,
        terms: keywords,
        refs: references(scope),
        values: (scope.match(/r\$\s*\d[\d.]*(?:,\d{1,2})?/g) ?? []).map((x) =>
          x.replace(/\s|\./g, "").replace(/,00$/, ""),
        ),
        dates: (scope.match(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g) ?? []).map(
          (d) => d.split(/[/.-]/).map(Number).join("/"),
        ),
      });
    }
  }
  return { points, truncated: false, omitted };
}
function different(a: string[], b: string[]) {
  return a.length === 1 && b.length === 1 && a[0] !== b[0];
}
function correlate(left: Point, right: Point): Link | undefined {
  const ref = left.refs.filter((x) => right.refs.includes(x));
  const common = left.terms.filter((x) => right.terms.includes(x));
  const theme = common.some((x) => x.includes(" "));
  if (!ref.length && !theme && common.length < 2) return;
  const has = (name: Role) =>
    left.roles.includes(name) || right.roles.includes(name);
  const opposes = (name: Role) =>
    left.roles.includes(name) !== right.roles.includes(name);
  let kind: Link["kind"] = "Tema em comum";
  if (
    left.paymentDate &&
    left.paymentDate === right.paymentDate &&
    left.referenceMonth &&
    right.referenceMonth &&
    left.referenceMonth !== right.referenceMonth
  )
    kind = "Meses de referência diferentes";
  else if (different(left.values, right.values)) kind = "Valores diferentes";
  else if (different(left.dates, right.dates)) kind = "Datas diferentes";
  else if (
    has("Pedido") &&
    has("Decisão mencionada") &&
    opposes("Pedido") &&
    opposes("Decisão mencionada")
  )
    kind = reading(
      left.roles.includes("Decisão mencionada") ? left.text : right.text,
    ).ruling
      ? "Pedido e decisão"
      : "Pedido e menção indireta";
  else if (
    left.caveats.includes("Ausência de oposição mencionada") ||
    right.caveats.includes("Ausência de oposição mencionada")
  )
    kind = "Negativa de oposição";
  else if (
    (left.paymentState &&
      right.paymentState &&
      left.paymentState !== right.paymentState) ||
    opposes("Contraponto") ||
    left.caveats.includes("Negação") !== right.caveats.includes("Negação")
  )
    kind = "Possível oposição";
  else if (ref.length) kind = "Referência comum";
  else if (opposes("Prova citada")) kind = "Prova e argumento";
  else if (opposes("Fundamento")) kind = "Fundamento e argumento";
  const score =
    (ref.length ? 10 : 0) +
    (theme ? 5 : 0) +
    Math.min(6, common.length) +
    (kind === "Tema em comum" ? 0 : 3);
  return {
    left,
    right,
    kind,
    prompt:
      kind === "Meses de referência diferentes"
        ? "Os textos citam " +
          left.paymentDate?.replace("marco", "março") +
          " e apontam para meses distintos (" +
          [left.referenceMonth, right.referenceMonth]
            .join(" e ")
            .replace("marco", "março") +
          "). Confira a qual parcela corresponde o comprovante."
        : questions[kind],
    shared: [...ref, ...common].slice(0, 5),
    score,
  };
}
function numbers(texts: string[]) {
  return processNumbers({
    texts,
    pages: [],
    skipped: [],
    thin: [],
    failed: [],
  });
}
export function buildMap(a: string[], b?: string[]) {
  return linkSources(indexSource(a), b ? indexSource(b) : undefined);
}
export function indexSource(texts: string[]) {
  return { ...extract(texts, "A"), numbers: numbers(texts) };
}
type Indexed = ReturnType<typeof indexSource>;
export function linkSources(A: Indexed, other?: Indexed) {
  const b = !!other;
  const B = other
    ? {
        ...other,
        points: other.points.map((p) => ({ ...p, doc: "B" as const })),
      }
    : { points: [], truncated: false, omitted: false };
  const ca = A.numbers,
    cb = other?.numbers ?? new Map<string, never>();
  const separate = !!(
    ca.size &&
    cb.size &&
    ![...ca.keys()].some((n) => cb.has(n))
  );
  const links: Link[] = [];
  // Index rare terms, cap posting lists and results to avoid quadratic work on repeated boilerplate.
  const index = new Map<string, number[]>();
  let limited = false;
  if (!separate) {
    const candidates = b ? B.points : A.points;
    candidates.forEach((p, i) => {
      for (const word of [...p.refs, ...p.terms]) {
        const row = index.get(word) ?? [];
        if (row.length < 64) row.push(i);
        else limited = true;
        index.set(word, row);
      }
    });
    A.points.forEach((p, i) => {
      const matches = new Set<number>();
      for (const word of [...p.refs, ...p.terms])
        for (const j of index.get(word) ?? []) if (b || j > i) matches.add(j);
      const best: Link[] = [];
      for (const j of matches) {
        const link = correlate(p, candidates[j]);
        if (link) best.push(link);
      }
      if (best.length > 3) limited = true;
      links.push(...best.sort((x, y) => y.score - x.score).slice(0, 3));
    });
  }
  return {
    points: [...A.points, ...B.points],
    links: links.sort((x, y) => y.score - x.score),
    limited,
    truncated: A.truncated || B.truncated,
    omitted: !!(A.omitted || B.omitted),
    separate,
    multiple: ca.size > 1 || cb.size > 1,
  };
}
export type ArgumentMap = ReturnType<typeof buildMap>;
