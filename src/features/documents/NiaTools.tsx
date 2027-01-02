import { useRef, useState } from "react";
import type { Report } from "./niaReader";
import type { Hit } from "./niaSummary";
import { clientDraft, suggestions } from "./niaInsights";
export type TaskOptions = {
  cases: { id: string; name: string }[];
  fixed?: string;
  save: (id: string, title: string, date: string) => Promise<void | string>;
};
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
export function Action({
  caption = "Revisar tarefa",
  item,
  options,
}: {
  item: { title: string; source?: { page: number; text: string } };
  caption?: string;
  options?: TaskOptions;
}) {
  const [title, setTitle] = useState(item.title),
    [date, setDate] = useState(""),
    [id, setId] = useState(options?.fixed ?? "");
  const [saved, setSaved] = useState("");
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
        {item.title}
        {item.source && " · pág. " + item.source.page}
      </strong>
      {item.source && <p>“{item.source.text}”</p>}
      {options && state === "idle" && (
        <details>
          <summary>{caption}</summary>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (lock.current || !valid || !title.trim()) return;
              lock.current = true;
              setState("saving");
              try {
                const taskId = await options.save(id, title.trim(), date);
                if (taskId) setSaved(taskId);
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
      {state === "done" && saved && (
        <a
          className="nia-task-link"
          href={"/tarefas?tarefa=" + encodeURIComponent(saved)}
          target="_blank"
          rel="noopener noreferrer"
        >
          Abrir tarefa em nova aba
        </a>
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
