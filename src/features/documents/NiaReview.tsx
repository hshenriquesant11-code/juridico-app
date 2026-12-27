import { ArgumentPanel } from "./ArgumentPanel";
import { useMemo, useRef, useState, useLayoutEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import type {
  CaseRecord,
  TaskRecord,
} from "../../repositories/operationalRepository";
import {
  getCaseDocumentSignedUrl,
  type CaseDocumentRecord,
} from "../../repositories/documentRepository";
import { readPdf, ReadError, type Report } from "./niaReader";
import {
  categories,
  compare,
  marked,
  interpret,
  crossCheck,
  evidence,
  pageTexts,
  type Extract,
} from "./reviewText";
import { fold } from "./niaSummary";
import { ScanPanel } from "./ScanPanel";
export type Context = {
  org: string;
  cases: CaseRecord[];
  fixed?: string;
  documents: CaseDocumentRecord[];
  loadTasks?: (id: string) => Promise<TaskRecord[]>;
};
const stages = {
  triage: "Triagem",
  documents: "Documentos",
  administrative: "Administrativo",
  judicial: "Judicial",
  concluded: "Concluído",
  archived: "Arquivado",
};
function TaskList({
  context,
  entry,
  report,
}: {
  context: Context;
  entry: CaseRecord;
  report: Report;
}) {
  const query = useQuery({
    queryKey: ["tasks", context.org, "nia-context", entry.id],
    queryFn: () => context.loadTasks!(entry.id),
    gcTime: 0,
    retry: false,
  });
  const text = useMemo(() => fold(pageTexts(report).join(" ")), [report]);
  if (query.isError)
    return (
      <p role="alert">Não foi possível consultar as tarefas deste caso.</p>
    );
  if (!query.data) return <p role="status">Consultando tarefas…</p>;
  const pending = query.data.filter(
    (t) =>
      t.organization_id === context.org &&
      t.case_id === entry.id &&
      (t.status === "pending" || t.status === "in_progress"),
  );
  return (
    <section>
      <h3>Tarefas em aberto ({pending.length})</h3>
      {!pending.length && (
        <p>
          Nenhuma tarefa aberta encontrada. Confira as providências antes de
          criar uma.
        </p>
      )}
      {pending.slice(0, 20).map((t) => {
        const terms = [
          ...new Set(fold(t.title).match(/[a-z]{5,}/g) ?? []),
        ].filter((w) => text.includes(w));
        return (
          <article key={t.id}>
            <strong>{t.title}</strong>
            <p>
              {t.due_date
                ? "Data cadastrada · " +
                  t.due_date.split("-").reverse().join("/")
                : "Sem data cadastrada"}
            </p>
            {terms.length > 0 && (
              <small>
                Termos em comum com o PDF · {terms.slice(0, 4).join(", ")}
              </small>
            )}
          </article>
        );
      })}
      {pending.length > 20 && (
        <p>Primeiras 20 tarefas. Consulte a lista completa em Tarefas.</p>
      )}
    </section>
  );
}
function CaseView({ report, context }: { report: Report; context?: Context }) {
  const [choice, setChoice] = useState("");
  const cases =
    context?.cases.filter(
      (c) =>
        c.organization_id === context.org &&
        (!context.fixed || context.fixed === c.id),
    ) ?? [];
  const entry = cases.find((c) => c.id === (context?.fixed ?? choice));
  const protocol = entry?.protocol_reference ?? null;
  const match = crossCheck(report, protocol);
  const actions = useMemo(() => evidence(report, "Providência"), [report]);
  if (!context || !cases.length)
    return (
      <p>
        Não há caso disponível para este documento. Confira o vínculo e o acesso
        à seção Casos.
      </p>
    );
  const docs = context.documents.filter(
    (d) =>
      d.organization_id === context.org &&
      d.status === "available" &&
      d.case_id === entry?.id,
  );
  return (
    <section>
      <label>
        Processo para conferência
        <select
          disabled={!!context.fixed}
          value={entry?.id ?? ""}
          onChange={(e) => setChoice(e.target.value)}
        >
          <option value="">Selecione o caso</option>
          {cases.map((c) => (
            <option key={c.id} value={c.id}>
              {c.protocol_reference || "NEK-" + c.id.slice(0, 8)} ·{" "}
              {c.benefit_type}
            </option>
          ))}
        </select>
      </label>
      <p>
        A escolha serve apenas para esta consulta. O cadastro e os vínculos
        permanecem inalterados.
      </p>
      {entry && (
        <>
          <h3>
            {entry.benefit_type} · {stages[entry.stage]}
          </h3>
          <p>
            {entry.status === "active"
              ? "Caso ativo"
              : entry.status === "closed"
                ? "Caso encerrado"
                : "Caso arquivado"}{" "}
            · Outros documentos disponíveis: {docs.length}.
          </p>
          <div className="nia-note">{match.note}</div>
          {Array.from(match.found.values())
            .slice(0, 8)
            .map((x) => (
              <p key={x.text}>
                {x.text} · pág. {x.page}
              </p>
            ))}
          {actions.total > 0 && (
            <>
              <h3>Providências para conferir no PDF</h3>
              {entry.status !== "active" ||
              ["archived", "concluded"].includes(entry.stage) ? (
                <p role="alert">
                  Há linguagem de providência em um caso já encerrado ou
                  arquivado. Confira a data do documento e a etapa do cadastro.
                </p>
              ) : null}
              {actions.rows.slice(0, 3).map((x, i) => (
                <p key={i}>
                  Pág. {x.page} · “{x.text}”
                </p>
              ))}
            </>
          )}
          {context.loadTasks ? (
            <TaskList context={context} report={report} entry={entry} />
          ) : (
            <p>A consulta de tarefas exige acesso à seção Tarefas.</p>
          )}
        </>
      )}
    </section>
  );
}
function Legal({ report }: { report: Report }) {
  const [filter, setFilter] = useState("Todos"),
    [limit, setLimit] = useState(12);
  const { rows, total } = useMemo(
    () => evidence(report, filter),
    [report, filter],
  );
  return (
    <section>
      <label>
        Tipo de trecho
        <select
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setLimit(12);
          }}
        >
          {["Todos", ...categories].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>
      <p>
        Indícios pela linguagem do texto. Um pedido, uma citação ou uma decisão
        anterior podem ter efeitos diferentes. Confira o contexto e o
        dispositivo.
      </p>
      <strong>
        {total} trecho(s) encontrado(s)
        {total > 500 ? " · exibindo os primeiros 500" : ""}
      </strong>
      {rows.slice(0, limit).map((row, i) => {
        const hints = interpret(row.text);
        return (
          <article key={i}>
            <strong>
              Pág. {row.page}
              {report.ocr?.includes(row.page) ? " · OCR" : ""}
            </strong>
            <p>“{row.text}”</p>
            {hints.map((h) => (
              <p className="nia-note" key={h.label}>
                <b>{h.label}</b> · {h.tip}
              </p>
            ))}
          </article>
        );
      })}
      {rows.length > limit && (
        <button type="button" onClick={() => setLimit(limit + 12)}>
          Mais trechos
        </button>
      )}
    </section>
  );
}
function Side({
  label,
  item,
  other,
}: {
  label: string;
  item?: Extract;
  other?: Extract;
}) {
  if (!item) return <div>—</div>;
  const [left, center, right] = marked(item.text, other?.text ?? "");
  return (
    <div>
      <strong>
        {label} · pág. {item.page}
      </strong>
      <p>
        {left}
        <mark>{center}</mark>
        {right}
      </p>
    </div>
  );
}
function Diff({ a, b }: { a: Report; b: Report }) {
  const [filter, setFilter] = useState("Todas"),
    [limit, setLimit] = useState(15);
  const diff = useMemo(() => {
    try {
      return compare(a, b);
    } catch {
      return null;
    }
  }, [a, b]);
  if (
    !pageTexts(a).some((s) => s.trim()) ||
    !pageTexts(b).some((s) => s.trim())
  )
    return (
      <p role="alert">
        É preciso texto nos dois arquivos. Use OCR antes de comparar.
      </p>
    );
  if (!diff)
    return (
      <p role="alert">
        O texto excede 40 mil trechos. Divida o arquivo para comparar.
      </p>
    );
  const rows =
    filter === "Todas" ? diff : diff.filter((x) => x.kind === filter);
  return (
    <section>
      <p>
        Comparação aproximada de texto por trechos. Espaços e formatação são
        ignorados. Marcações destacam a região diferente.
      </p>
      <label>
        Diferenças entre A e B
        <select
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setLimit(15);
          }}
        >
          {["Todas", "Alterado", "Incluído", "Retirado", "Deslocado"].map(
            (f) => (
              <option key={f} value={f}>
                {f} (
                {f === "Todas"
                  ? diff.length
                  : diff.filter((x) => x.kind === f).length}
                )
              </option>
            ),
          )}
        </select>
      </label>
      {!rows.length && (
        <p>Nenhuma diferença encontrada neste recorte do texto lido.</p>
      )}
      {rows.slice(0, limit).map((row, i) => (
        <article key={i}>
          <h3>{row.kind}</h3>
          <div className="nia-pair">
            <Side label="A" item={row.before} other={row.after} />
            <Side label="B" item={row.after} other={row.before} />
          </div>
          {row.kind !== "Deslocado" && (
            <small>
              {interpret(
                (row.before?.text ?? "") + " " + (row.after?.text ?? ""),
              )
                .map((x) => x.label)
                .join(" · ")}
            </small>
          )}
        </article>
      ))}
      {rows.length > limit && (
        <button type="button" onClick={() => setLimit(limit + 15)}>
          Mais diferenças
        </button>
      )}
    </section>
  );
}
function Comparison({
  argumentsView,
  report,
  context,
  name,
}: {
  report: Report;
  context?: Context;
  argumentsView: boolean;
  name: string;
}) {
  const [second, setSecond] = useState<{
    report: Report;
    name: string;
    id?: string;
  }>();
  const [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  const current = useRef<AbortController | null>(null);
  const docs =
    context?.documents.filter(
      (d) =>
        d.organization_id === context.org &&
        d.status === "available" &&
        d.mime_type === "application/pdf",
    ) ?? [];
  useLayoutEffect(() => () => current.current?.abort(), []);
  function clear() {
    current.current?.abort();
    current.current = null;
    setSecond(undefined);
    setStatus("");
    setBusy(false);
  }
  async function load(source: File | CaseDocumentRecord) {
    clear();
    const ctl = new AbortController();
    current.current = ctl;
    setBusy(true);
    setStatus("Abrindo o segundo PDF…");
    const timeout = setTimeout(() => {
      if (current.current === ctl) {
        clear();
        setStatus("Tempo esgotado. Tente um arquivo menor.");
      }
    }, 180000);
    try {
      const local = source instanceof File;
      const input = local ? source : await getCaseDocumentSignedUrl(source);
      const result = await readPdf(input, ctl.signal, (msg) => {
        if (!ctl.signal.aborted) setStatus(msg);
      });
      if (!ctl.signal.aborted) {
        setSecond({
          report: result,
          name: local ? source.name : source.original_name,
          id: local ? undefined : source.id,
        });
        setStatus("");
      }
    } catch (e) {
      if (!ctl.signal.aborted)
        setStatus(
          e instanceof ReadError
            ? e.message
            : "Não foi possível abrir o segundo documento. Confira o arquivo e o acesso.",
        );
    } finally {
      clearTimeout(timeout);
      if (current.current === ctl) setBusy(false);
    }
  }
  const available =
    second && (!second.id || docs.some((d) => d.id === second.id));
  return (
    <section>
      <h3>A · {name}</h3>
      <details
        key={String(argumentsView) + String(!!second)}
        open={!argumentsView}
      >
        <summary>
          {second ? "Trocar segundo PDF" : "Adicionar segundo PDF"}
        </summary>
        <label>
          Segundo PDF do dispositivo
          <input
            type="file"
            accept=".pdf,application/pdf"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void load(file);
            }}
          />
        </label>
        {docs.length > 0 && (
          <label>
            Ou escolha um PDF do escritório
            <select
              disabled={busy}
              value={second?.id ?? ""}
              onChange={(e) => {
                const d = docs.find((x) => x.id === e.target.value);
                if (d) void load(d);
                else clear();
              }}
            >
              <option value="">Escolher arquivo</option>
              {docs.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.original_name} · {d.created_at.slice(0, 10)}
                </option>
              ))}
            </select>
          </label>
        )}
      </details>
      <p role="status">{status}</p>
      {(busy || second) && (
        <button type="button" onClick={clear}>
          {busy ? "Cancelar leitura" : "Remover segundo PDF"}
        </button>
      )}
      {second && !available && (
        <p>O documento selecionado não está mais disponível.</p>
      )}
      {second && available && (
        <>
          <h3>B · {second.name}</h3>
          {second.report.source && (
            <ScanPanel
              report={second.report}
              apply={(r) => setSecond({ ...second, report: r })}
              key={second.name}
            />
          )}
          {[report, second.report].map((r, i) => {
            const weak = [
              ...r.skipped,
              ...r.failed,
              ...r.thin,
              ...(r.uncertain ?? []),
            ];
            return (
              <div key={i}>
                {weak.length > 0 && (
                  <p role="alert">
                    Comparação parcial · {i ? "B" : "A"} · confira as páginas{" "}
                    {weak.join(", ")}.
                  </p>
                )}
                {!!r.ocr?.length && (
                  <p>
                    OCR em {i ? "B" : "A"} · páginas {r.ocr.join(", ")}
                  </p>
                )}
              </div>
            );
          })}
          {!argumentsView && <Diff a={report} b={second.report} />}
        </>
      )}
      {argumentsView && !busy && (
        <ArgumentPanel
          key={String(!!available)}
          a={report}
          b={available ? second.report : undefined}
        />
      )}
    </section>
  );
}
export function NiaReview({
  report,
  view,
  context,
  name,
}: {
  report: Report;
  view: string;
  context?: Context;
  name: string;
}) {
  return (
    <>
      {view === "Leitura jurídica" && <Legal report={report} />}
      {view === "Contexto do caso" && (
        <CaseView report={report} context={context} />
      )}
      <div hidden={view !== "Comparar PDFs" && view !== "Argumentos"}>
        <Comparison
          argumentsView={view === "Argumentos"}
          report={report}
          context={context}
          name={name}
        />
      </div>
    </>
  );
}
