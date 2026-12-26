import { rank, ready } from "./niaRank";
import { useEffect, useRef, useState } from "react";
import type { Report } from "./niaReader";
import type { Hit } from "./niaSummary";
import { answer, clientDraft, suggestions, type Passage } from "./niaInsights";
export type TaskOptions = {
  cases: { id: string; name: string }[];
  fixed?: string;
  save: (id: string, title: string, date: string) => Promise<void>;
};
function Conversation({ report }: { report: Report }) {
  const [question, setQuestion] = useState("");
  const [history, setHistory] = useState<
    { question: string; matches: Passage[] }[]
  >([]);
  const [working, setWorking] = useState(false);
  const [available, setAvailable] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    void ready().then((ok) => {
      if (!ctl.signal.aborted) setAvailable(ok);
    });
    return () => {
      ctl.abort();
      active.current?.abort();
    };
  }, []);
  function ask(q: string) {
    if (!q.trim() || working) return;
    setWorking(true);
    const ctl = new AbortController();
    active.current = ctl;
    setTimeout(async () => {
      if (ctl.signal.aborted) return;
      const found = answer(q, report);
      const matches = enabled
        ? await rank(
            q,
            found,
            AbortSignal.any([ctl.signal, AbortSignal.timeout(12000)]),
          )
        : found;
      if (ctl.signal.aborted) return;
      setHistory((prev) => [{ question: q, matches }, ...prev].slice(0, 6));
      setWorking(false);
      setQuestion("");
    }, 20);
  }
  return (
    <section aria-label="Perguntas locais">
      <p>
        Pergunte sobre o texto lido. A NIA procura trechos por assunto e
        palavras da pergunta. Confira cada resposta no original.
      </p>
      {available && (
        <button
          type="button"
          disabled={working}
          aria-pressed={enabled}
          onClick={() => setEnabled(!enabled)}
        >
          {enabled
            ? "Desativar IA local"
            : "Usar IA local para ordenar trechos"}
        </button>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(question);
        }}
      >
        <label>
          Pergunta sobre o PDF
          <input
            type="text"
            autoComplete="off"
            maxLength={240}
            value={question}
            disabled={working}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Qual prazo foi mencionado?"
          />
        </label>
        <div className="nia-filters">
          <button type="submit" disabled={working || !question.trim()}>
            {working ? "Buscando…" : "Perguntar"}
          </button>
          {["O que foi decidido?", "Qual é o prazo?", "Quais os valores?"].map(
            (q) => (
              <button
                type="button"
                key={q}
                disabled={working}
                onClick={() => ask(q)}
              >
                {q}
              </button>
            ),
          )}
        </div>
      </form>
      <div aria-live="polite">
        {history.map((turn, i) => (
          <article key={i}>
            <h3>{turn.question}</h3>
            {!turn.matches.length ? (
              <p>
                Não encontrei uma resposta nos trechos lidos. Tente outras
                palavras ou confira o original.
              </p>
            ) : (
              turn.matches.slice(0, 3).map((m) => (
                <p key={m.page + "-" + m.text}>
                  <strong>
                    Pág. {m.page}
                    {report.ocr?.includes(m.page) ? " · OCR" : ""}
                  </strong>{" "}
                  “{m.text}”
                </p>
              ))
            )}
          </article>
        ))}
      </div>
    </section>
  );
}

function Draft({ overview }: { overview: Hit[] }) {
  const [edited, setDraft] = useState<string>();
  const draft = edited ?? clientDraft(overview);
  const [message, setMessage] = useState("");
  if (!overview.length) return <p>Sem trechos suficientes. Tente o OCR.</p>;
  return (
    <section>
      <p>
        Rascunho para revisão. Confira o contexto, os nomes e os dados sigilosos
        antes de compartilhar. A NEKA não envia mensagens aqui.
      </p>
      <label>
        Resumo para o cliente
        <textarea
          rows={10}
          spellCheck={false}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setMessage("");
          }}
        />
      </label>
      <button
        type="button"
        disabled={!draft.trim()}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(draft);
            setMessage("Rascunho copiado.");
          } catch {
            setMessage("Selecione o texto e copie manualmente.");
          }
        }}
      >
        Copiar rascunho
      </button>
      <p role="status">{message}</p>
    </section>
  );
}
function Action({
  item,
  options,
}: {
  item: ReturnType<typeof suggestions>[number];
  options?: TaskOptions;
}) {
  const [title, setTitle] = useState(item.title),
    [date, setDate] = useState(""),
    [id, setId] = useState(options?.fixed ?? "");
  const lock = useRef(false);
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">(
    "idle",
  );
  const valid =
    options?.cases.some((c) => c.id === id) &&
    (!options.fixed || options.fixed === id);
  return (
    <article>
      <strong>
        {item.title} · pág. {item.source.page}
      </strong>
      <p>“{item.source.text}”</p>
      {options && state === "idle" && (
        <details>
          <summary>Revisar tarefa</summary>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (lock.current || !valid || !title.trim()) return;
              lock.current = true;
              setState("saving");
              try {
                await options.save(id, title.trim(), date);
                setState("done");
              } catch {
                setState("error");
              }
            }}
          >
            <label>
              Caso vinculado
              <select
                required
                value={id}
                disabled={!!options.fixed}
                onChange={(e) => setId(e.target.value)}
              >
                <option value="">Escolha o caso</option>
                {options.cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Título da tarefa
              <input
                value={title}
                required
                maxLength={120}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label>
              Data conferida (opcional)
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <p>
              Ao confirmar, o escritório recebe apenas a tarefa e o vínculo com
              o caso e o cliente. O trecho do PDF não será anexado.
            </p>
            <button type="submit" disabled={!title.trim() || !valid}>
              Confirmar criação
            </button>
          </form>
        </details>
      )}
      {state !== "idle" && (
        <p role="status">
          {state === "saving"
            ? "Salvando…"
            : state === "done"
              ? "Tarefa criada."
              : "Não foi possível confirmar. Confira a lista de tarefas antes de repetir."}
        </p>
      )}
    </article>
  );
}
export function NiaTools({
  report,
  overview,
  view,
  options,
}: {
  report: Report;
  overview: Hit[];
  view: string;
  options?: TaskOptions;
}) {
  const items = suggestions(report);
  return (
    <>
      <div hidden={view !== "Perguntar à NIA"}>
        <Conversation key={report.ocr?.length ?? 0} report={report} />
      </div>
      <div hidden={view !== "Para o cliente"}>
        <Draft overview={overview} />
      </div>
      <div hidden={view !== "Tarefas"}>
        <p>São sugestões para conferência. Nenhum prazo é calculado.</p>
        {!options && (
          <p>
            Para criar uma tarefa, é necessário acesso a Tarefas, Clientes e
            Casos e um caso disponível.
          </p>
        )}
        {!items.length && (
          <p>Nenhuma sugestão identificada nos trechos lidos.</p>
        )}
        {items.map((item) => (
          <Action key={item.title} item={item} options={options} />
        ))}
      </div>
    </>
  );
}
