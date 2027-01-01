import { reading } from "./reading";
import { interpret } from "./reviewText";
import { fold, type Hit } from "./niaSummary";
import type { Report } from "./niaReader";

const subjects = [
  {
    ask: /\b(ressalvas?|condicao|condicoes|excecoes|consequencias?)\b/,
    find: /\b(exceto|salvo|sob pena|caso nao|desde que|condicionad[oa]|se houver|ressalvad[ao])\b/,
  },
  {
    ask: /\b(negado|negada|indeferido|indeferida|negou|indeferiu|negativa)\b/,
    find: /\b(indefiro|indeferid[oa]|nego|nao (?:defiro|acolho|concedo)|rejeito|improcedente|negad[oa])\b/,
  },
  {
    ask: /\b(pedidos?|pleiteado|requereu)\b/,
    find: /\b(requer|requereu|pleiteia|pedido|postula|pede)\b/,
  },
  {
    ask: /\b(prazo|prazos|dias|vencimento|vence|vencer)\b/,
    find: /\b(prazos?|vencimento|dias?|horas?|meses|ate o dia)\b/,
  },
  {
    ask: /\b(quanto|valor|valores|pagar|pagamento)\b/,
    find: /r\$|\b(reais|valor|honorarios|multa|custas|pagamento)\b/,
  },
  {
    ask: /\b(decisao|decidiu|juiz|resultado|sentenca|julgamento|decidido)\b/,
    find: /\b(decido|resolvo|julgo|sentenca|determino|homologo|defiro|indefiro|nego|acolho|condeno|decisao)\b/,
  },
  {
    ask: /\b(fazer|providencias?|exigido|solicitado|exigencias?|apresentar|cumprir|exige|pediu|solicitou)\b/,
    find: /\b(apresent\w*|determin\w*|intim\w*|comprov\w*|junt\w*|manifeste\w*|dever\w*|exig\w*|sob pena)\b/,
  },
  {
    ask: /\b(partes|envolvidos)\b/,
    find: /\b(autor|reu|requerente|requerido|exequente|executado|contratante|contratada)\b/,
  },
  {
    ask: /\b(quando|data|datas)\b/,
    find: /\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d+ de \w+ de \d{4}/,
  },
];
const stop = new Set(
  "como por para dos das que quando qual quais onde quem esta este esse essa pela pelo sobre fala diz menciona consta tem foi sao uma documento pdf texto mencionado menciona indicado indicada mencionados mencionada citado citados citada preciso devo fazer pode mostrar diga favor dele dela nos aos com meu minha juiz informa ha seria sera caso meus mais outro outra".split(
    " ",
  ),
);
export type Passage = { page: number; text: string; score: number };
export function answer(question: string, report: Report) {
  const q = fold(question.slice(0, 240));
  const topics = subjects.filter((s) => s.ask.test(q));
  const terms = [...new Set(q.match(/[a-z0-9]+/g) ?? [])]
    .filter(
      (t) =>
        t.length >= 3 && !stop.has(t) && !topics.some((s) => s.ask.test(t)),
    )
    .slice(0, 10);
  if (!terms.length && !topics.length) return [];
  const best: Passage[] = [];
  const texts =
    report.texts ??
    report.pages.map((page) => page.map((h) => h.text).join(" "));
  texts.forEach((raw, index) => {
    const chunks = raw
      .replace(/\s+/g, " ")
      .split(/(?<=[!?;])\s+|(?<=\.)\s+(?=[A-ZÁÉÍÓÚÇÃÔ])/u);
    for (const chunk of chunks) {
      for (let pos = 0; pos < chunk.length; pos += 640) {
        const part = chunk.slice(pos, pos + 640);
        const text = fold(part);
        const matches = terms.filter((t) =>
          text.includes(t.length > 5 ? t.replace(/s$/, "") : t),
        );
        const contextual = topics.filter((s) => s.find.test(text));
        if (topics.includes(subjects[6]) && reading(part).release) continue;
        if (
          topics.includes(subjects[1]) &&
          (!subjects[1].find.test(text) || reading(part).ambiguous)
        )
          continue;
        if (terms.length && !matches.length) continue;
        if (topics.length && !contextual.length) continue;
        const score = matches.length * 5 + contextual.length * 3;
        if (!score || (best.length === 5 && best[4].score >= score)) continue;
        const excerpt =
          (pos ? "…" : "") + part + (pos + 640 < chunk.length ? "…" : "");
        if (best.some((h) => h.text === excerpt)) continue;
        best.push({ page: index + 1, text: excerpt, score });
        best.sort((a, b) => b.score - a.score);
        if (best.length > 5) best.pop();
      }
    }
  });
  return best;
}

const vocabulary: [RegExp, string][] = [
  [
    /\bintim(a[cç][aã]o|e-se|em-se)\b/i,
    "Uma intimação é um aviso formal do processo.",
  ],
  [
    /\b(juntada|juntar|junte-se)\b/i,
    "Juntar um documento significa incluí-lo no processo.",
  ],
  [
    /\bmanifest(a[cç][aã]o|ar|e-se)\b/i,
    "Manifestar-se significa apresentar uma resposta.",
  ],
  [/\bper[ií]cia\b/i, "A perícia é uma avaliação feita por um especialista."],
  [
    /\b(indeferido|indefiro|indeferimento)\b/i,
    "Indeferir significa negar um pedido.",
  ],
  [
    /\b(deferido|defiro|deferimento)\b/i,
    "Deferir significa aceitar um pedido.",
  ],
  [/\b(?:custas)\b/i, "Custas são despesas do processo."],
];
export function clientDraft(overview: Hit[]) {
  const parts = ["Olá! Separei os principais pontos do documento para você."];
  const explained = new Set<string>();
  for (const hit of overview.slice(0, 5)) {
    const notes = interpret(hit.text).map((h) => h.label);
    const qualify = notes.some((x) =>
      [
        "Pedido da parte",
        "Citação ou histórico",
        "Ressalva ou condição",
        "Negação",
      ].includes(x),
    );
    const gloss = qualify
      ? undefined
      : /\b(não|nao|nunca|sem)\b/i.test(hit.text)
        ? undefined
        : vocabulary.find(
            ([rule, meaning]) => rule.test(hit.text) && !explained.has(meaning),
          )?.[1];
    if (gloss) explained.add(gloss);
    const heading = notes.includes("Citação ou histórico")
      ? "Trecho que pode se referir a outra decisão"
      : notes.includes("Pedido da parte")
        ? "O que foi pedido"
        : hit.labels.includes("Decisões")
          ? "O que o documento diz sobre a decisão"
          : hit.labels.includes("Providências")
            ? "O que precisa de atenção"
            : hit.labels.includes("Prazos e datas")
              ? "Datas e prazos citados"
              : hit.labels.includes("Valores")
                ? "Valores citados"
                : "Informação do documento";
    const simple = hit.text
      .replace(
        /\bintime-se (?:a|o) /gi,
        "O juízo pede que se avise a pessoa indicada: ",
      )
      .replace(/\bdeverá apresentar\b/gi, "precisa apresentar")
      .replace(/\bno prazo de\b/gi, "em")
      .replace(/\bproceder à juntada de/gi, "incluir no processo")
      .replace(/\bacostad([oa]s?)\b/gi, "anexad$1")
      .replace(/\bexordial\b/gi, "pedido inicial");
    const note =
      !qualify && simple !== hit.text && !hit.text.includes("…")
        ? "Em outras palavras, " + simple + "\n"
        : "";
    parts.push(
      heading +
        " (pág. " +
        hit.page +
        ")\n" +
        note +
        "“" +
        hit.text +
        "”" +
        (gloss ? "\n" + gloss : ""),
    );
  }
  parts.push(
    "Vamos conferir se há alguma ação necessária e qual é a data correta antes de tomar uma providência.",
  );
  return parts.join("\n\n");
}
export function suggestions(report: Report) {
  const choices = [
    ["Providências", "Conferir a providência solicitada"],
    ["Prazos e datas", "Validar a data e o prazo na fonte oficial"],
    ["Decisões", "Revisar a decisão e avaliar os próximos passos"],
    ["Valores", "Conferir valores e pagamentos mencionados"],
  ];
  const all = report.pages.flat();
  return choices.flatMap(([label, title]) => {
    const source = all.find(
      (h) =>
        h.labels.includes(label) &&
        !reading(h.text).contextual &&
        !(label === "Providências" && !reading(h.text).measure) &&
        !(label === "Decisões" && reading(h.text).ambiguous) &&
        !interpret(h.text).some(
          (x) =>
            x.label === "Citação ou histórico" ||
            x.label === "Pedido da parte" ||
            (label === "Providências" && x.label === "Negação"),
        ),
    );
    return source ? [{ title, source }] : [];
  });
}
