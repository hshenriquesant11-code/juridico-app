type Session = {
  prompt: (q: string, opts: { signal: AbortSignal }) => Promise<string>;
  clone: (opts: { signal: AbortSignal }) => Promise<Session>;
  destroy: () => void;
};
type Translation = {
  translate: (s: string, opts: { signal: AbortSignal }) => Promise<string>;
  destroy: () => void;
};
type Factory<T> = {
  availability: (opts: object) => Promise<string>;
  create: (opts: object) => Promise<T>;
};
function apis() {
  return window as unknown as {
    LanguageModel?: Factory<Session>;
    Translator?: Factory<Translation>;
  };
}
const english = {
  expectedInputs: [{ type: "text", languages: ["en"] }],
  expectedOutputs: [{ type: "text", languages: ["en"] }],
};
const pt = { sourceLanguage: "en", targetLanguage: "pt" };
export async function supported() {
  const { LanguageModel, Translator } = apis();
  if (!LanguageModel || !Translator) return false;
  try {
    const states = await Promise.all([
      LanguageModel.availability(english),
      Translator.availability(pt),
    ]);
    return states.every((s) =>
      ["available", "downloadable", "downloading"].includes(s),
    );
  } catch {
    return false;
  }
}
const guides: Record<string, string> = {
  tarefas:
    "Open Tasks, select New task, enter a title, check the date before saving.",
  documentos:
    "Open Documents, search by file name and check the linked case before opening.",
  clientes: "In Clients, search for an existing record before adding a person.",
  leads:
    "In Leads, open New lead, record the contact source and check details before saving.",
  casos:
    "In Cases, find the case and check the linked client and current stage.",
  intimacoes:
    "Open Notices and verify the publication at the official source before recording any deadline.",
  financeiro:
    "Open Finance and check the selected period before reviewing income and expenses.",
};
export type Style = "guide" | "first" | "check" | "simple";
const instructions = {
  guide: "Explain the steps conversationally.",
  first: "Explain only the first step.",
  check: "Highlight what to check and why.",
  simple: "Rephrase very simply for a beginner.",
};
export async function prepare(
  signal: AbortSignal,
  progress: (n: number) => void,
) {
  const { LanguageModel, Translator } = apis();
  if (!LanguageModel || !Translator) throw Error();
  const monitor = (m: EventTarget) =>
    m.addEventListener("downloadprogress", (e) =>
      progress(Math.round((e as ProgressEvent).loaded * 100)),
    );
  // Start both operations directly in the activation gesture. Never preload on page load.
  const [model, translation] = await Promise.allSettled([
    LanguageModel.create({ ...english, signal, monitor }),
    Translator.create({ ...pt, signal, monitor }),
  ]);
  if (
    signal.aborted ||
    model.status !== "fulfilled" ||
    translation.status !== "fulfilled"
  ) {
    if (model.status === "fulfilled") model.value.destroy();
    if (translation.status === "fulfilled") translation.value.destroy();
    throw Error();
  }
  const base = model.value,
    translator = translation.value;
  // Only validated guides for fixed UI topics. Never key this by user input.
  const cache = new Map<string, string>();
  let closed = false;
  return {
    destroy() {
      closed = true;
      cache.clear();
      base.destroy();
      translator.destroy();
    },
    async reply(topic: string, style: Style, stop: AbortSignal) {
      stop.throwIfAborted();
      if (
        closed ||
        !Object.hasOwn(guides, topic) ||
        !Object.hasOwn(instructions, style)
      )
        throw Error();
      const key = topic + ":" + style;
      const saved = cache.get(key);
      if (saved) return saved;
      const session = await base.clone({ signal: stop });
      try {
        const text = await session.prompt(
          "NIA app guide. Only given facts. 1–2 friendly English sentences, up to 35 words. No legal advice, invented features, claimed actions, links or markdown. " +
            instructions[style] +
            " Facts: " +
            guides[topic],
          { signal: stop },
        );
        if (!text.trim() || text.length > 360) throw Error();
        const result = (
          await translator.translate(text, { signal: stop })
        ).trim();
        if (
          !result ||
          result.length > 450 ||
          /[0-9@<>#*]|https?:|www\.|senha|token|pix|jurisprud|petição|advogad|sentença|contrato|código de acesso/i.test(
            result,
          )
        )
          throw Error();
        stop.throwIfAborted();
        if (closed) throw Error();
        cache.set(key, result);
        return result;
      } finally {
        session.destroy();
      }
    },
  };
}
export type Engine = Awaited<ReturnType<typeof prepare>>;
