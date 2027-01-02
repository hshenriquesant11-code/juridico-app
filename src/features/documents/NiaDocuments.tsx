import { NiaReview, type Context } from "./NiaReview";
import { ScanPanel } from "./ScanPanel";
import { NiaTools, type TaskOptions } from "./NiaTools";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  getCaseDocumentSignedUrl,
  type CaseDocumentRecord,
} from "../../repositories/documentRepository";
import { filters, fold, summarize, type Hit } from "./niaSummary";
import { ReadError, readPdf, type Report } from "./niaReader";
import "./niaDocuments.css";

export function NiaDocuments({
  record,
  initial,
  compare,
  options,
  context,
  close,
}: {
  record: CaseDocumentRecord | File;
  initial?: File[];
  compare?: boolean;
  close: () => void;
  options?: TaskOptions;
  context?: Context;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [status, setStatus] = useState("Preparando leitura local…");
  const [error, setError] = useState("");
  const [report, setReport] = useState<Report>();
  const [view, setView] = useState(
    compare ? "Comparar PDFs" : initial?.length ? "Dossiê" : "Resumo",
  );
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(20);
  const local = record instanceof File;
  const name = local ? record.name : record.original_name;
  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    const controller = new AbortController();
    const signal = controller.signal;
    const timer = setTimeout(() => {
      controller.abort();
      setError(
        "A leitura demorou demais. Divida o PDF em partes e tente de novo.",
      );
    }, 180000);
    async function run() {
      try {
        await Promise.resolve();
        signal.throwIfAborted();
        const input =
          record instanceof File
            ? record
            : await getCaseDocumentSignedUrl(record, "nia");
        const result = await readPdf(input, signal, (msg) => {
          if (!signal.aborted) setStatus(msg);
        });
        if (!signal.aborted) setReport(result);
      } catch (e) {
        if (!signal.aborted)
          setError(
            e instanceof ReadError
              ? e.message
              : "Não foi possível ler este PDF. Confira o arquivo e tente novamente.",
          );
      } finally {
        clearTimeout(timer);
      }
    }
    void run();
    return () => {
      controller.abort();
      clearTimeout(timer);
      node.close();
    };
  }, [record]);
  const overview = useMemo(
    () => (report ? summarize(report.pages) : []),
    [report],
  );
  const hits = useMemo(() => {
    if (!report) return [];
    const query = fold(search.trim());
    return report.pages
      .flat()
      .filter(
        (h) =>
          (view === "Detalhado" || h.labels.includes(view)) &&
          (!query || fold(h.text).includes(query)),
      );
  }, [report, search, view]);
  const tools = [
    "Dossiê",
    "Argumentos",
    "Comparar PDFs",
    "Contexto do caso",
    "Leitura jurídica",
    "Perguntar à NIA",
    "Para o cliente",
    "Tarefas",
  ];
  const tool = tools.includes(view);
  const summary = view === "Resumo";
  const visible = summary ? overview : hits.slice(0, limit);
  function change(label: string) {
    setView(label);
    setSearch("");
    setLimit(20);
  }
  return (
    <dialog
      className="nia-reader"
      ref={dialog}
      aria-labelledby="nia-doc-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header>
        <span
          data-nia-reading={error ? "error" : report ? "ready" : "reading"}
          aria-hidden="true"
        />
        <div>
          <span>NIA DOCUMENTOS · 1.7</span>
          <h2 id="nia-doc-title">{name}</h2>
        </div>
        <button type="button" onClick={close}>
          {report || error ? "Fechar" : "Cancelar"}
        </button>
      </header>
      <div className="nia-document-body">
        <p className="nia-privacy">
          {local
            ? "Leitura local, sem upload."
            : "Leitura local da cópia privada."}{" "}
          O resumo é descartado ao fechar. Em Dossiê, você pode escolher o que
          salvar na memória do processo.
        </p>
        {error ? (
          <p role="alert">
            {error}
            <span data-nia-recovery="pdf" />
          </p>
        ) : !report ? (
          <p role="status">{status}</p>
        ) : (
          <>
            <strong>
              {report.pages.length -
                report.failed.length -
                report.skipped.length}{" "}
              de {report.pages.length} páginas com texto
            </strong>
            {report.skipped.length > 0 && (
              <p role="alert">
                Sem texto detectado. Use o OCR nas páginas{" "}
                {report.skipped.join(", ")}.
                <span data-nia-recovery="pdf" />
              </p>
            )}
            {report.failed.length > 0 && (
              <p role="alert">
                Leitura incompleta. Falha nas páginas {report.failed.join(", ")}
                .
                <span data-nia-recovery="pdf" />
              </p>
            )}
            {report.thin.length > 0 && (
              <p role="alert">
                Texto curto ou possivelmente incompleto nas páginas{" "}
                {report.thin.join(", ")}.
                <span data-nia-recovery="pdf" />
              </p>
            )}
            {report.source && (
              <ScanPanel
                report={report}
                apply={(r) => {
                  setReport(r);
                  if (
                    ![
                      "Comparar PDFs",
                      "Argumentos",
                      "Dossiê",
                      "Perguntar à NIA",
                    ].includes(view)
                  )
                    change("Resumo");
                }}
              />
            )}
            {report.ocr?.length ? (
              <p>
                Páginas com OCR: {report.ocr.join(", ")}. Confira o
                reconhecimento no original.
              </p>
            ) : null}
            {report.uncertain?.length ? (
              <p role="alert">
                Baixa confiança no OCR das páginas {report.uncertain.join(", ")}
                .
                <span data-nia-recovery="pdf" />
              </p>
            ) : null}
            <p className="nia-advisory">
              A seleção pode omitir texto, imagens e tabelas. Confira o
              original. A NIA não calcula vencimentos.
            </p>
            <div
              className="nia-filters nia-document-tools"
              role="group"
              aria-label="Ferramentas do documento"
            >
              {["Resumo", ...tools].map((label) => (
                <button
                  type="button"
                  key={label}
                  aria-pressed={view === label}
                  onClick={() => change(label)}
                >
                  {label}
                </button>
              ))}
            </div>
            {!tool && (
              <div
                className="nia-filters"
                role="group"
                aria-label="Exibição do resumo"
              >
                {["Detalhado", ...filters].map((label) => (
                  <button
                    type="button"
                    key={label}
                    aria-pressed={view === label}
                    onClick={() => change(label)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <NiaReview
              options={options}
              initial={initial}
              change={change}
              report={report}
              view={view}
              name={name}
              context={context}
            />
            {![
              "Dossiê",
              "Perguntar à NIA",
              "Comparar PDFs",
              "Argumentos",
            ].includes(view) && (
              <small>As ferramentas desta visão usam o PDF principal.</small>
            )}
            <NiaTools
              report={report}
              overview={overview}
              view={view}
              options={options}
            />
            {!tool && (
              <>
                {!summary && (
                  <input
                    type="search"
                    aria-label="Buscar nos trechos"
                    placeholder="Buscar nos trechos selecionados"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setLimit(20);
                    }}
                  />
                )}
                <p role="status">
                  {summary
                    ? "Visão geral"
                    : hits.length + " trechos selecionados"}
                </p>
                {visible.length === 0 && (
                  <p>
                    Nenhum trecho selecionado nesta visão. Consulte o original.
                  </p>
                )}
                {visible.map((hit: Hit, i) => (
                  <article key={i}>
                    <strong>
                      Pág. {hit.page} · {hit.labels.join(" · ") || "Contexto"}
                    </strong>
                    <p>{hit.text}</p>
                  </article>
                ))}
                {!summary && hits.length > limit && (
                  <button type="button" onClick={() => setLimit(limit + 20)}>
                    Mostrar mais trechos
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
