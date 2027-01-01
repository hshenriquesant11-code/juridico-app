import { SourcePage } from "./SourcePage";
import { Chronology, Relation } from "./TimelinePanel";
import { useState, useEffect, useLayoutEffect, useRef, useMemo } from "react";
import { ReadingNote } from "./ReadingNote";
import { ProcessNotebook, type NotebookOptions } from "./ProcessNotebook";
import { Draft } from "./ArgumentPanel";
import { draftRoute, type Route } from "./argumentDraft";
import {
  type Source,
  type Dossier,
  type Turn,
  type Match,
  type Focus,
  querySession,
  sessionInput,
  dossier,
  letters,
} from "./dossier";
import { rank, ready } from "./niaRank";
import { fold } from "./niaSummary";

type Quote = Pick<Match, "source" | "page" | "text">;
const same = (a: Quote, b: Quote) =>
  a.source === b.source && a.page === b.page && a.text === b.text;
function Caption({
  source,
  index,
  page,
}: {
  source: Source;
  index: number;
  page: number;
}) {
  return (
    <div className="nd-caption">
      <b>{letters[index]}</b>
      <strong>{source.name}</strong>{" "}
      <SourcePage label={letters[index]} report={source.report} page={page} />
    </div>
  );
}
function runAnalysis<T extends Dossier | Turn>(
  docs: Source[],
  signal: AbortSignal,
  question?: string,
  previous?: Focus,
) {
  return new Promise<T>((resolve, reject) => {
    let worker: Worker | undefined;
    const stop = () => {
      worker?.terminate();
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    };
    const abort = () => {
      stop();
      reject(Error());
    };
    const timer = setTimeout(abort, 60000);
    signal.addEventListener("abort", abort, { once: true });
    try {
      signal.throwIfAborted();
      const data = sessionInput(docs);
      if (typeof Worker === "undefined") {
        const value = question
          ? querySession(question, data, previous)
          : dossier(data.map((d) => d.texts));
        stop();
        resolve(value as T);
        return;
      }
      worker = new Worker(new URL("./dossierWorker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (e: MessageEvent<T>) => {
        stop();
        resolve(e.data);
      };
      worker.onerror = worker.onmessageerror = abort;
      worker.postMessage({ docs: data, question, previous });
    } catch {
      abort();
    }
  });
}
type RenderQuote = (quote: Quote) => React.ReactNode;
function Connections({
  docs,
  quote,
  select,
}: {
  docs: Source[];
  quote: RenderQuote;
  select: (a: number, b: number) => void;
}) {
  const [result, setResult] = useState<{ docs: Source[]; map?: Dossier }>();
  const [route, setRoute] = useState<Route | null>();
  const [term, setTerm] = useState("");
  const [kind, setKind] = useState("");
  useEffect(() => {
    const ctl = new AbortController();
    void runAnalysis<Dossier>(docs, ctl.signal)
      .then((map) => {
        if (ctl.signal.aborted) return;
        setResult({ docs, map });
        if (map.clusters.length)
          void draftRoute().then((r) => {
            if (!ctl.signal.aborted) setRoute(r);
          });
      })
      .catch(() => {
        if (!ctl.signal.aborted) setResult({ docs });
      });
    return () => ctl.abort();
  }, [docs]);
  if (!result || result.docs !== docs)
    return (
      <p role="status">Cruzando textos e referências entre os arquivos…</p>
    );
  if (!result.map)
    return (
      <p role="alert">
        Não foi possível comparar o conjunto. Tente menos documentos.
        <span data-nia-recovery="" />
      </p>
    );
  const map = result.map;
  if (map.blocked)
    return (
      <p role="alert">
        Os números de processo divergem. Confira os arquivos antes de reunir as
        fontes.
        <span data-nia-recovery="" />
      </p>
    );
  const timeline = (
    <Chronology
      key={docs.length}
      data={map.timeline}
      quote={quote}
      pairs={map.pairs}
    />
  );
  if (docs.length === 1) return timeline;
  const words = fold(term.trim());
  const matches = (text: string) => !words || fold(text).includes(words);
  const clusters = map.clusters.filter(
    (c) =>
      !kind &&
      matches(c.topic + " " + c.quotes.map((q) => q.point.text).join(" ")),
  );
  const pairs = map.pairs.map((p) => ({
    ...p,
    items: p.items.filter(
      (i) =>
        (!kind || i.kind === kind) &&
        matches(i.left.text + " " + i.right.text + " " + i.shared.join(" ")),
    ),
  }));
  const count = map.pairs.filter((p) => p.count).length;
  return (
    <>
      <div className="nd-stats">
        <div>
          <b>{docs.length}</b> PDFs
        </div>
        <div>
          <b>
            {count} de {map.pairs.length}
          </b>{" "}
          pares com relações
        </div>
        <div>
          <b>{map.clusters.length}</b> referências em 3 ou mais PDFs
        </div>
      </div>
      {timeline}
      {map.unverified && (
        <p className="nia-note">
          Há arquivos sem um único número de processo identificável. Confirme se
          as fontes pertencem ao mesmo caso.
        </p>
      )}
      <small>
        Relações sugeridas por termos e referências comuns. Confira as fontes,
        inclusive as negativas e as condições.{" "}
        {map.partial &&
          "Seleção parcial por relevância. Até 1.600 trechos por PDF, 20 temas e 12 relações por par nesta visão."}
      </small>
      <div className="nia-controls">
        <input
          type="search"
          aria-label="Buscar no conjunto"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          placeholder="Pesquisar em todas as relações"
        />
        <select
          aria-label="Tipo de relação"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="">Todas as relações</option>
          {[
            ...new Set(map.pairs.flatMap((p) => p.items.map((i) => i.kind))),
          ].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      {!!clusters.length && <h3>Em comum entre as fontes</h3>}
      {clusters.map((c) => (
        <details className="nd-row" key={c.topic}>
          <summary>
            {c.topic} · {c.quotes.map((q) => letters[q.source]).join(" · ")}
          </summary>
          {c.quotes.map((q) =>
            quote({ source: q.source, page: q.point.page, text: q.point.text }),
          )}
          {route && <Draft link={c.quotes.map((q) => q.point)} route={route} />}
        </details>
      ))}
      <h3>Cruzamento por documento</h3>
      {!pairs.some((p) => p.items.length) && (
        <p>Nenhuma relação encontrada nesta seleção. Confira os originais.</p>
      )}
      {pairs.map((p) =>
        (!kind && !words) || p.items.length ? (
          <details key={p.a + "-" + p.b} className="nd-row">
            <summary>
              <span>
                {letters[p.a]} × {letters[p.b]}
              </span>{" "}
              {p.items.length
                ? p.items[0].kind
                : "Informação insuficiente · Sem correspondência"}
              {p.items.length > 1 ? " · +" + (p.items.length - 1) : ""}
            </summary>
            <p>
              {docs[p.a].name} · {docs[p.b].name}
            </p>
            <button type="button" onClick={() => select(p.a, p.b)}>
              Abrir mapa deste par
            </button>
            {p.items.map((link, i) => (
              <article key={i}>
                <h4>{link.kind}</h4>
                <Relation link={link} />
                {quote({ source: p.a, ...link.left })}
                {quote({ source: p.b, ...link.right })}
                <p className="nia-note">{link.prompt}</p>
              </article>
            ))}
          </details>
        ) : null,
      )}
    </>
  );
}
function focusName(focus: Focus) {
  return [
    focus.terms.join(" "),
    focus.intent,
    focus.target === undefined || !letters[focus.target]
      ? ""
      : "PDF " + letters[focus.target],
  ]
    .filter(Boolean)
    .join(" · ");
}
function Questions({
  resumed,
  docs,
  quote,
  turns,
  setTurns,
  clear,
}: {
  resumed?: Focus;
  docs: Source[];
  quote: RenderQuote;
  turns: Turn[];
  setTurns: (next: Turn[]) => void;
  clear: () => void;
}) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [available, setAvailable] = useState(false);
  const current = useRef<AbortController | null>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (resumed) field.current?.focus();
  }, [resumed]);
  const previous = turns.find((t) => t.matches.length)?.focus ?? resumed;
  useEffect(() => {
    let active = true;
    void ready().then((ok) => {
      if (active) setAvailable(ok);
    });
    return () => {
      active = false;
    };
  }, []);
  useLayoutEffect(() => () => current.current?.abort(), []);
  async function ask(input: string) {
    if (current.current || !input.trim()) return;
    const question = input.trim().slice(0, 240);
    const ctl = new AbortController();
    current.current = ctl;
    setBusy(true);
    setMessage("");
    try {
      const turn = await runAnalysis<Turn>(
        docs,
        ctl.signal,
        question,
        previous,
      );
      if (enabled && turn.matches.length > 1) {
        const top = turn.matches.slice(0, 5);
        const ordered = await rank(
          question,
          top,
          AbortSignal.any([ctl.signal, AbortSignal.timeout(12000)]),
        );
        turn.matches = [...(ordered as Match[]), ...turn.matches.slice(5)];
      }
      ctl.signal.throwIfAborted();
      setTurns([turn, ...turns].slice(0, 8));
      setQ("");
    } catch {
      if (!ctl.signal.aborted)
        setMessage(
          "Não consegui consultar o conjunto. Tente novamente ou use menos PDFs.",
        );
    } finally {
      if (!ctl.signal.aborted) {
        current.current = null;
        setBusy(false);
      }
    }
  }
  function reset() {
    current.current?.abort();
    current.current = null;
    setQ("");
    setMessage("");
    setBusy(false);
    clear();
  }
  return (
    <section aria-label="Perguntas locais">
      <h3>Converse com os documentos</h3>
      <p>
        Faça uma pergunta e continue pelo assunto. Por exemplo, pergunte sobre
        horas extras e depois escreva “E na defesa?”. Para mudar de assunto,
        indique o novo tema.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void ask(q);
        }}
      >
        <label>
          {docs.length === 1
            ? "Pergunta sobre o PDF"
            : "Pergunta sobre os PDFs"}
          <input
            ref={field}
            type="text"
            maxLength={240}
            autoComplete="off"
            spellCheck={false}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            disabled={busy}
            placeholder="O que foi pedido sobre horas extras?"
          />
        </label>
        <div className="nia-filters">
          <button
            className="nd-primary"
            type="submit"
            disabled={!q.trim() || busy}
          >
            {busy ? "Buscando…" : "Perguntar"}
          </button>
          {(previous
            ? ["E na defesa?", "E quais as provas?", "E a decisão?"]
            : ["O que foi decidido?", "Qual é o prazo?", "Quais os valores?"]
          ).map((label) => (
            <button
              type="button"
              key={label}
              disabled={busy}
              onClick={() => void ask(label)}
            >
              {label}
            </button>
          ))}
        </div>
        {previous && focusName(previous) && (
          <p className="nia-note">Assunto em memória · {focusName(previous)}</p>
        )}
        {(!!turns.length || busy || !!resumed) && (
          <button type="button" onClick={reset}>
            Limpar memória
          </button>
        )}
        {available && (
          <button
            type="button"
            aria-pressed={enabled}
            disabled={busy}
            onClick={() => setEnabled(!enabled)}
          >
            {enabled
              ? "Desativar IA local"
              : "Usar IA local para ordenar trechos"}
          </button>
        )}
      </form>
      {message && (
        <p role="alert">
          {message}
          <span data-nia-recovery="" />
        </p>
      )}
      <div aria-live="polite">
        {turns.map((turn, i) => (
          <article key={turns.length - i}>
            <h3>{turn.question}</h3>
            {turn.follow && (
              <small>Continuação · {focusName(turn.focus)}</small>
            )}
            {turn.invalid ? (
              <p>
                Esse PDF não está no conjunto. Indique uma das letras exibidas.
              </p>
            ) : !turn.matches.length ? (
              <p>
                Não encontrei uma resposta nos trechos lidos. Tente outras
                palavras ou confira o original.
              </p>
            ) : (
              <>
                <p>
                  {turn.matches.length}{" "}
                  {turn.matches.length === 1 ? "trecho" : "trechos"} em{" "}
                  {new Set(turn.matches.map((m) => m.source)).size === 1
                    ? "1 PDF"
                    : new Set(turn.matches.map((m) => m.source)).size + " PDFs"}
                  . Confira o contexto no original.
                </p>
                {turn.matches.map(quote)}
              </>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
function PinnedDraft({ pins }: { pins: Quote[] }) {
  const [route, setRoute] = useState<Route | null>();
  useEffect(() => {
    let active = true;
    void draftRoute().then((r) => {
      if (active) setRoute(r);
    });
    return () => {
      active = false;
    };
  }, []);
  if (!route)
    return (
      <small>
        Para gerar uma síntese, use um navegador com modelo local compatível.
      </small>
    );
  const excerpts = pins.map(({ text }) => ({
    text,
    terms: fold(text).match(/[a-z]{5,}/g) ?? [],
  }));
  return <Draft route={route} link={excerpts} />;
}
export function CaseMemory({
  onResume,
  notebook,
  view,
  docs,
  select,
}: {
  onResume?: () => void;
  notebook?: NotebookOptions;
  view: string;
  docs: Source[];
  select: (a: number, b: number) => void;
}) {
  const [pins, setPins] = useState<Quote[]>([]);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [epoch, setEpoch] = useState(0);
  const [revision, setRevision] = useState(0);
  const [resumed, resume] = useState<Focus>();
  const clear = () => {
    resume(undefined);
    setTurns([]);
    setPins([]);
    setEpoch((n) => n + 1);
  };
  const pages = useMemo(
    () => docs.reduce((total, s) => total + s.report.pages.length, 0),
    [docs],
  );
  const quote = (q: Quote) => {
    const pinned = pins.some((p) => same(p, q));
    return (
      <blockquote
        className="nd-quote"
        key={q.source + "." + q.page + "." + q.text}
      >
        <Caption source={docs[q.source]} index={q.source} page={q.page} />
        <p>“{q.text}”</p>
        <ReadingNote text={q.text} />
        <button
          type="button"
          aria-pressed={pinned}
          disabled={!pinned && pins.length >= 12}
          onClick={() => {
            setRevision((n) => n + 1);
            setPins(
              pinned
                ? pins.filter((p) => !same(p, q))
                : [...pins, { source: q.source, page: q.page, text: q.text }],
            );
          }}
        >
          {pinned ? "Desafixar" : "Fixar na memória"}
        </button>
      </blockquote>
    );
  };
  return (
    <>
      <div className="nd-memory">
        <div>
          <strong>Memória da análise</strong>
          <small>
            {pages} páginas · {turns.length}/8 perguntas · {pins.length}/12
            trechos fixados
          </small>
        </div>
        {!!(turns.length || pins.length) &&
          (view !== "Perguntar à NIA" || !turns.length) && (
            <button type="button" onClick={clear}>
              Limpar memória
            </button>
          )}
      </div>
      <small>
        Fechar, remover uma fonte ou refazer o OCR limpa a sessão. A memória
        salva no processo permanece até você excluí-la.
      </small>
      {notebook && (
        <ProcessNotebook
          {...notebook}
          input={{
            turns,
            clips: pins.map((p) => ({
              file: docs[p.source].name.slice(0, 255),
              page: p.page,
              text: p.text,
              ocr: !!docs[p.source].report.ocr?.includes(p.page),
            })),
            resume: (f) => {
              if (f || resumed) {
                setTurns([]);
                setEpoch((n) => n + 1);
              }
              resume(f);
              if (f) onResume?.();
            },
          }}
        />
      )}
      {pins.length > 0 && (
        <details className="nd-row">
          <summary>Trechos fixados · {pins.length}</summary>
          {pins.map(quote)}
          {pins.length >= 2 && pins.length <= 6 && (
            <PinnedDraft key={revision} pins={pins} />
          )}
          {pins.length > 6 && (
            <small>
              Para comparar trechos fixados com o modelo local, selecione de 2 a
              6.
            </small>
          )}
        </details>
      )}
      <div hidden={view !== "Perguntar à NIA"}>
        <Questions
          key={epoch}
          resumed={resumed}
          docs={docs}
          quote={quote}
          turns={turns}
          setTurns={setTurns}
          clear={clear}
        />
      </div>
      {view === "Dossiê" && (
        <>
          <Connections docs={docs} quote={quote} select={select} />
          {docs.length === 1 && (
            <p className="nia-note">
              Adicione outro PDF para comparar as fontes. Com três ou mais, a
              NIA também procura referências em comum no conjunto.
            </p>
          )}
        </>
      )}
    </>
  );
}
