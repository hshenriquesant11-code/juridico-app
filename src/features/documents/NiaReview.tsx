import { ComparisonChat } from "./ComparisonChat";
import { SourcePage } from "./SourcePage";
import type { TaskOptions } from "./NiaTools";
import { reading } from "./reading";
import { ReadingNote } from "./ReadingNote";
import { CaseMemory } from "./CaseMemory";
import { letters, caseNumbers, sameNumbers, type Source } from "./dossier";
import { ArgumentPanel } from "./ArgumentPanel";
import {
  useMemo,
  useRef,
  useState,
  useLayoutEffect,
  useEffectEvent,
  useEffect,
} from "react";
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
  user?: string;
  org: string;
  client?: string;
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
      <p role="alert">
        Não foi possível consultar as tarefas deste caso.
        <span data-nia-recovery="" />
      </p>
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
                  <span data-nia-recovery="" />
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
        const hints = interpret(row.text).filter(
          (x) => x.label !== "Providência" || reading(row.text).measure,
        );
        return (
          <article key={i}>
            <strong>
              Pág. {row.page}
              {report.ocr?.includes(row.page) ? " · OCR" : ""}
            </strong>
            <p>“{row.text}”</p>
            <ReadingNote text={row.text} />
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
  report,
  label,
  item,
  other,
}: {
  report: Report;
  label: string;
  item?: Extract;
  other?: Extract;
}) {
  if (!item) return <div>—</div>;
  const [left, center, right] = marked(item.text, other?.text ?? "");
  return (
    <div>
      <SourcePage label={label} report={report} page={item.page} />
      <p>
        {left}
        <mark>{center}</mark>
        {right}
      </p>
    </div>
  );
}
type Pair = { options?: TaskOptions; a: Report; b: Report; labels: string };
type Changes = ReturnType<typeof compare>;

function Diff(props: Pair) {
  const { a, b } = props;
  const result = useMemo(() => {
    const pages = [pageTexts(a), pageTexts(b)];
    if (pages.some((doc) => !doc.some((text) => text.trim())))
      return { kind: "empty" } as const;
    if (
      pages.some((doc) => doc.reduce((n, page) => n + page.length, 0) >= 90000)
    )
      return { kind: "large", pages } as const;
    try {
      return { kind: "ready", diff: compare(a, b) } as const;
    } catch {
      return { kind: "limit" } as const;
    }
  }, [a, b]);
  if (result.kind === "empty")
    return (
      <p role="alert">
        É preciso texto nos dois arquivos. Use OCR antes de comparar.
        <span data-nia-recovery="" />
      </p>
    );
  if (result.kind === "limit") return <Limit />;
  if (result.kind === "large")
    return <LargeDiff pair={props} pages={result.pages} />;
  return <Differences {...props} diff={result.diff} />;
}
function Limit() {
  return (
    <p role="alert">
      O texto excede 40 mil trechos. Divida o arquivo para comparar.
      <span data-nia-recovery="" />
    </p>
  );
}
function LargeDiff({ pair, pages }: { pair: Pair; pages: string[][] }) {
  const [retry, restart] = useState(0);
  const [state, setState] = useState<{
    pages: string[][];
    result: Changes | "error" | "cancelled" | "limit";
  }>();
  const cancel = useRef<(() => void) | null>(null);
  // O botão de cancelar já precisa estar ligado quando a comparação aparece.
  useLayoutEffect(() => {
    let worker: Worker | undefined,
      done = false;
    function stop() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker?.terminate();
      cancel.current = null;
    }
    function finish(result: Changes | "error" | "cancelled" | "limit") {
      if (done) return;
      stop();
      setState({ pages, result });
    }
    const timer = setTimeout(() => finish("error"), 45000);
    cancel.current = () => finish("cancelled");
    try {
      worker = new Worker(new URL("./comparisonWorker.ts", import.meta.url), {
        type: "module",
      });
      worker.onmessage = (event) => finish(event.data);
      worker.onerror = worker.onmessageerror = () => finish("error");
      worker.postMessage(pages);
    } catch {
      clearTimeout(timer);
      queueMicrotask(() => finish("error"));
    }
    return stop;
  }, [pages, retry]);
  const result = state?.pages === pages ? state.result : undefined;
  if (!result)
    return (
      <div>
        <p role="status">Comparando os textos neste dispositivo…</p>
        <button type="button" onClick={() => cancel.current?.()}>
          Cancelar comparação
        </button>
      </div>
    );
  if (result === "limit") return <Limit />;
  if (typeof result === "string")
    return (
      <div>
        <p role="status">
          {result === "cancelled"
            ? "Comparação cancelada."
            : "Não foi possível comparar os textos. Tente novamente ou divida os PDFs."}
        </p>
        <button
          type="button"
          onClick={() => {
            setState(undefined);
            restart((n) => n + 1);
          }}
        >
          Repetir comparação
        </button>
      </div>
    );
  return <Differences {...pair} diff={result} />;
}
function Differences({
  a,
  b,
  labels,
  options,
  diff,
}: Pair & { diff: Changes }) {
  const [filter, setFilter] = useState("Todas"),
    [limit, setLimit] = useState(15);
  const rows =
    filter === "Todas" ? diff : diff.filter((x) => x.kind === filter);
  return (
    <section>
      <p>
        Comparação aproximada de texto por trechos. Espaços e formatação são
        ignorados. Marcações destacam a região diferente.
      </p>
      <div className="nd-compare">
        <div>
          {" "}
          <label>
            Diferenças entre {labels[0]} e {labels[1]}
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
                <Side
                  report={a}
                  label={labels[0]}
                  item={row.before}
                  other={row.after}
                />
                <Side
                  report={b}
                  label={labels[1]}
                  item={row.after}
                  other={row.before}
                />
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
        </div>
        {diff.length > 0 && (
          <ComparisonChat
            changes={diff}
            labels={labels}
            options={options}
            a={a}
            b={b}
          />
        )}
      </div>
    </section>
  );
}
type Extra = Source & { record?: CaseDocumentRecord; local?: File };
type DeskProps = {
  options?: TaskOptions;
  report: Report;
  context?: Context;
  name: string;
  view: string;
  initial?: File[];
  change?: (view: string) => void;
};
const unchanged = (a: CaseDocumentRecord, b: CaseDocumentRecord) =>
  a.id === b.id &&
  a.organization_id === b.organization_id &&
  a.storage_path === b.storage_path &&
  a.case_id === b.case_id &&
  a.client_id === b.client_id &&
  a.size_bytes === b.size_bytes &&
  a.created_at === b.created_at;
function officeDocs(context: Context | undefined, extra: Extra[]) {
  const client =
    context?.client ??
    extra.find((s) => s.record?.client_id)?.record?.client_id;
  const fixed =
    context?.fixed ?? extra.find((s) => s.record?.case_id)?.record?.case_id;
  return (
    context?.documents.filter(
      (d) =>
        d.organization_id === context.org &&
        d.status === "available" &&
        d.mime_type === "application/pdf" &&
        (!client || client === d.client_id) &&
        (!fixed || !d.case_id || fixed === d.case_id),
    ) ?? []
  );
}
function sameFile(a: File, b: File) {
  return (
    a === b ||
    (a.name === b.name &&
      a.size === b.size &&
      a.lastModified === b.lastModified)
  );
}
function Desk({
  options,
  report,
  context,
  name,
  view,
  initial,
  change,
}: DeskProps) {
  const [extra, setExtra] = useState<Extra[]>([]);
  const [version, setVersion] = useState(0);
  const [selection, setSelection] = useState<[number, number]>([0, 1]);
  const [status, setStatus] = useState(""),
    [busy, setBusy] = useState(false);
  const [failures, setFailures] = useState<string[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const active = useRef<AbortController | null>(null);
  const authorized = officeDocs(context, extra);
  const choices = authorized.filter(
    (d) => !extra.some((s) => s.record?.id === d.id),
  );
  const unavailable = extra.some(
    (s) => s.record && !authorized.some((d) => unchanged(s.record!, d)),
  );
  const all = useMemo(
    () => [{ report, name }, ...extra],
    [report, name, extra],
  );
  const numbers = useMemo(() => all.map((s) => caseNumbers(s.report)), [all]);
  const incompatible = !sameNumbers(numbers);
  const fixedCase =
    context?.fixed ??
    extra.find((s) => s.record?.case_id)?.record?.case_id ??
    undefined;
  const client =
    context?.client ??
    extra.find((s) => s.record?.client_id)?.record?.client_id;
  const memoryCases =
    context?.cases.filter(
      (c) =>
        c.organization_id === context.org &&
        (!client || client === c.client_id) &&
        (!fixedCase || fixedCase === c.id),
    ) ?? [];
  const [first, second] = selection;
  const left = all[first],
    right = all[second];
  const multi = view === "Dossiê" || view === "Perguntar à NIA";
  const pairing = view === "Argumentos" || view === "Comparar PDFs";
  const budget = letters.length - all.length;
  const newSet = () => {
    setVersion((n) => n + 1);
    setSelection([0, 1]);
    setChosen([]);
  };
  function cancel() {
    active.current?.abort();
    active.current = null;
    setPending([]);
    setStatus("");
    setBusy(false);
  }
  const [pending, setPending] = useState<CaseDocumentRecord[]>([]);
  // Drop all derived state before displaying an updated access list.
  const revoked =
    unavailable ||
    pending.some((d) => !authorized.some((s) => unchanged(s, d)));
  useLayoutEffect(() => {
    if (!revoked) return;
    active.current?.abort();
    active.current = null;
    const timer = setTimeout(() => {
      setPending([]);
      setExtra([]);
      setChosen([]);
      setSelection([0, 1]);
      setVersion((n) => n + 1);
      setBusy(false);
      setStatus("O documento selecionado não está mais disponível.");
      setFailures([]);
    }, 0);
    return () => clearTimeout(timer);
  }, [revoked]);
  useLayoutEffect(() => () => active.current?.abort(), []);
  async function load(batch: (File | CaseDocumentRecord)[]) {
    if (!batch.length || active.current) return;
    const ctl = new AbortController();
    active.current = ctl;
    setPending(
      batch.filter((d): d is CaseDocumentRecord => !(d instanceof File)),
    );
    const accepted: Extra[] = [];
    const failed: string[] = [];
    const known = [...numbers];
    setBusy(true);
    setFailures([]);
    setStatus("Preparando a leitura…");
    const deadline = setTimeout(() => {
      if (ctl === active.current) {
        cancel();
        setStatus("Tempo esgotado. Tente menos PDFs por vez.");
      }
    }, 180000);
    try {
      for (const entry of batch) {
        ctl.signal.throwIfAborted();
        const local = entry instanceof File;
        const title = local ? entry.name : entry.original_name;
        const selected = [...extra, ...accepted];
        if (accepted.length >= budget) {
          failed.push(
            "Limite de seis PDFs. Os demais arquivos ficaram de fora.",
          );
          break;
        }
        if (
          local
            ? (report.source instanceof File &&
                sameFile(entry, report.source)) ||
              selected.some((x) => x.local && sameFile(x.local, entry))
            : selected.some((x) => x.record?.id === entry.id)
        ) {
          failed.push(title + " · Já adicionado.");
          continue;
        }
        if (
          !local &&
          !officeDocs(context, selected).some((d) => unchanged(entry, d))
        ) {
          failed.push(
            "Um arquivo está indisponível ou pertence a outro caso ou cliente.",
          );
          continue;
        }
        try {
          setStatus("Lendo " + title + "…");
          const input = local
            ? entry
            : await getCaseDocumentSignedUrl(entry, "nia");
          ctl.signal.throwIfAborted();
          const next = await readPdf(input, ctl.signal, (msg) => {
            if (!ctl.signal.aborted) setStatus(title + " · " + msg);
          });
          ctl.signal.throwIfAborted();
          const ids = caseNumbers(next);
          if (!sameNumbers([...known, ids])) {
            failed.push(
              title + " · Número de processo diferente. Analise separadamente.",
            );
            continue;
          }
          known.push(ids);
          accepted.push({
            name: title,
            report: next,
            local: local ? entry : undefined,
            record: local ? undefined : entry,
          });
        } catch (e) {
          ctl.signal.throwIfAborted();
          failed.push(
            title +
              " · " +
              (e instanceof ReadError
                ? e.message
                : "Não foi possível abrir o PDF. Confira o acesso e o arquivo."),
          );
        }
      }
      if (!ctl.signal.aborted) {
        if (accepted.length) setExtra((prev) => [...prev, ...accepted]);
        setStatus("");
        setFailures(failed);
        setChosen([]);
      }
    } catch {
      if (!ctl.signal.aborted)
        setStatus("Não foi possível concluir a leitura.");
    } finally {
      clearTimeout(deadline);
      if (active.current === ctl) {
        active.current = null;
        setPending([]);
        setBusy(false);
      }
    }
  }
  const begin = useEffectEvent(() => {
    if (initial?.length) void load(initial);
  });
  useEffect(() => {
    const timer = setTimeout(() => begin(), 0);
    return () => clearTimeout(timer);
  }, []);
  function remove(index: number) {
    cancel();
    setExtra(extra.filter((_, i) => i !== index));
    setFailures([]);
    newSet();
  }
  const pick = (a: number, b: number) => {
    setSelection([a, b]);
    change?.("Argumentos");
  };
  if (revoked) return <p>O documento selecionado não está mais disponível.</p>;
  return (
    <section className="nd-desk">
      <div className="nd-heading">
        <h3>{multi ? "Fontes da análise" : "Documentos selecionados"}</h3>
        <span>
          {all.length} / {letters.length} PDFs
        </span>
      </div>
      <div className="nd-files">
        <div className="nd-file">
          <h3>A · {name}</h3>
          <small>{report.pages.length} pág. · principal</small>
        </div>
        {extra.map((s, i) => (
          <div className="nd-file" key={version + "." + i}>
            <h3>
              {letters[i + 1]} · {s.name}
            </h3>
            <small>
              {s.report.pages.length} pág. ·{" "}
              {s.record ? "escritório" : "dispositivo"}
            </small>
            <button type="button" disabled={busy} onClick={() => remove(i)}>
              {i === 0 && extra.length === 1
                ? "Remover segundo PDF"
                : "Remover " + letters[i + 1]}
            </button>
            {s.report.source && (
              <ScanPanel
                compact
                report={s.report}
                apply={(r) => {
                  cancel();
                  setExtra((prev) =>
                    prev.map((x) => (x === s ? { ...x, report: r } : x)),
                  );
                  setVersion((n) => n + 1);
                }}
              />
            )}
          </div>
        ))}
      </div>
      {budget > 0 && (
        <details
          key={view + "." + all.length}
          open={
            view === "Comparar PDFs" || (view === "Dossiê" && !extra.length)
          }
        >
          <summary>
            {!extra.length && pairing
              ? "Adicionar segundo PDF"
              : "Adicionar PDFs"}
          </summary>
          <label>
            {!extra.length && pairing
              ? "Segundo PDF do dispositivo"
              : "PDFs do dispositivo"}
            <input
              type="file"
              multiple
              accept=".pdf,application/pdf"
              disabled={busy}
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (files.length) void load(files);
              }}
            />
          </label>
          {choices.length > 0 &&
            (multi ? (
              <fieldset>
                <legend>PDFs do escritório · mesmo cliente e processo</legend>
                <div className="nd-office">
                  {choices.map((d) => (
                    <label key={d.id}>
                      <input
                        type="checkbox"
                        checked={chosen.includes(d.id)}
                        disabled={
                          busy ||
                          (!chosen.includes(d.id) && chosen.length >= budget)
                        }
                        onChange={(e) =>
                          setChosen(
                            e.target.checked
                              ? [...chosen, d.id]
                              : chosen.filter((id) => id !== d.id),
                          )
                        }
                      />
                      {d.original_name} · {d.created_at.slice(0, 10)}
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  disabled={busy || !chosen.length}
                  onClick={() =>
                    void load(choices.filter((d) => chosen.includes(d.id)))
                  }
                >
                  Adicionar selecionados ({chosen.length})
                </button>
              </fieldset>
            ) : (
              <label>
                Ou escolha um PDF do escritório
                <select
                  disabled={busy}
                  value=""
                  onChange={(e) => {
                    const d = choices.find((x) => x.id === e.target.value);
                    if (d) void load([d]);
                  }}
                >
                  <option value="">Escolher arquivo</option>
                  {choices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.original_name} · {d.created_at.slice(0, 10)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          <small>
            Até 20 MB e 600 páginas por PDF. Os arquivos locais ficam no
            dispositivo.
          </small>
        </details>
      )}
      <p role="status">{status}</p>
      {busy && (
        <button type="button" onClick={cancel}>
          Cancelar leitura
        </button>
      )}
      {failures.map((msg, i) => (
        <p key={i} role="alert">
          {msg}
          <span data-nia-recovery="" />
        </p>
      ))}
      {all.length > 1 &&
        all.map(({ report: r }, i) => {
          const weak = [
            ...r.skipped,
            ...r.failed,
            ...r.thin,
            ...(r.uncertain ?? []),
          ];
          return weak.length &&
            (view === "Comparar PDFs" ? i === first || i === second : i > 0) ? (
            <p role="alert" key={i}>
              Comparação parcial · {letters[i]} · confira as páginas{" "}
              {[...new Set(weak)].sort((a, b) => a - b).join(", ")}.
              <span data-nia-recovery="" />
            </p>
          ) : null;
        })}
      {incompatible ? (
        <p role="alert">
          Os números de processo divergem após a leitura. Remova a fonte de
          outro processo para continuar.
          <span data-nia-recovery="" />
        </p>
      ) : (
        <>
          {pairing && all.length > 2 && (
            <label>
              Par para revisão
              <select
                value={Math.min(first, second) + "-" + Math.max(first, second)}
                onChange={(e) => {
                  const [a, b] = e.target.value.split("-").map(Number);
                  setSelection([a, b]);
                }}
              >
                {all.flatMap((x, a) =>
                  all.map((y, b) =>
                    b > a ? (
                      <option key={a + "-" + b} value={a + "-" + b}>
                        {letters[a]} · {x.name} × {letters[b]} · {y.name}
                      </option>
                    ) : null,
                  ),
                )}
              </select>
            </label>
          )}
          {view === "Comparar PDFs" && right && (
            <div className="nia-order">
              <div>
                <strong>Anterior · {letters[first]}</strong> {left.name}
                <br />
                <strong>Nova · {letters[second]}</strong> {right.name}
              </div>
              <button
                type="button"
                onClick={() => setSelection([second, first])}
              >
                Inverter versões
              </button>
            </div>
          )}
          <div hidden={!multi}>
            <CaseMemory
              key={JSON.stringify([
                version,
                report.ocr?.length,
                context?.user,
                fixedCase,
                memoryCases.map((c) => [c.id, c.protocol_reference]),
              ])}
              notebook={
                context?.user && memoryCases.length
                  ? {
                      user: context.user,
                      org: context.org,
                      cases: memoryCases,
                      fixed: fixedCase,
                      numbers,
                    }
                  : undefined
              }
              docs={all}
              onResume={() => change?.("Perguntar à NIA")}
              select={pick}
              view={view}
            />
          </div>
          {view === "Comparar PDFs" && right && (
            <Diff
              labels={letters[first] + letters[second]}
              key={[version, first, second, report.ocr?.length].join("-")}
              options={
                options && memoryCases.length
                  ? {
                      ...options,
                      fixed: fixedCase ?? options.fixed,
                      cases: options.cases.filter((candidate) =>
                        memoryCases.some((c) => c.id === candidate.id),
                      ),
                    }
                  : undefined
              }
              a={left.report}
              b={right.report}
            />
          )}
          {view === "Argumentos" && (
            <ArgumentPanel
              labels={letters[first] + letters[second]}
              key={first + "-" + second + "." + !!right}
              a={left.report}
              b={right?.report}
            />
          )}
        </>
      )}
    </section>
  );
}
export function NiaReview(props: DeskProps) {
  const { view, report, context } = props;
  return (
    <>
      {view === "Leitura jurídica" && <Legal report={report} />}
      {view === "Contexto do caso" && (
        <CaseView report={report} context={context} />
      )}
      <div
        hidden={
          ![
            "Comparar PDFs",
            "Argumentos",
            "Dossiê",
            "Perguntar à NIA",
          ].includes(view)
        }
      >
        <Desk
          key={JSON.stringify([
            context?.org,
            context?.user,
            context?.fixed,
            context?.client,
            props.name,
          ])}
          {...props}
        />
      </div>
    </>
  );
}
