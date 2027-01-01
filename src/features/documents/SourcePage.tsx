import { useEffect, useRef, useState } from "react";
import { withPdf, type Report } from "./niaReader";
import { pageTexts } from "./reviewText";

function Preview({
  file,
  page,
  title,
  text,
  close,
}: {
  file: Blob;
  page: number;
  title: string;
  text: string;
  close: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const picture = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    const dialog = modal.current!,
      canvas = picture.current!;
    dialog.showModal();
    const ctl = new AbortController(),
      signal = ctl.signal;
    void withPdf(file, signal, async (doc) => {
      const sheet = await doc.getPage(page);
      signal.throwIfAborted();
      const unit = sheet.getViewport({ scale: 1 });
      const viewport = sheet.getViewport({
        scale: Math.min(3, 1900 / Math.max(unit.width, unit.height)),
      });
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const job = sheet.render({ canvas, viewport, background: "white" });
      const abort = () => job.cancel();
      signal.addEventListener("abort", abort, { once: true });
      try {
        await job.promise;
      } finally {
        signal.removeEventListener("abort", abort);
      }
    }).then(
      () => {
        if (!signal.aborted) setState("ready");
      },
      () => {
        if (!signal.aborted) setState("failed");
      },
    );
    return () => {
      ctl.abort();
      dialog.close();
    };
  }, [file, page]);
  return (
    <dialog
      ref={modal}
      className="nd-preview"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        e.stopPropagation();
        close();
      }}
    >
      <div>
        <strong>{title}</strong>
        <button type="button" onClick={close}>
          Voltar à análise
        </button>
      </div>
      {state === "loading" && <p role="status">Abrindo a página…</p>}
      {state === "failed" && (
        <p role="alert">
          Não consegui exibir a página. Confira o original.
          <span data-nia-recovery="" />
        </p>
      )}
      <canvas
        ref={picture}
        role="img"
        aria-label={title}
        hidden={state !== "ready"}
      />
      {text && (
        <details>
          <summary>Texto extraído da página</summary>
          <p>{text}</p>
        </details>
      )}
    </dialog>
  );
}
export function SourcePage({
  label,
  report,
  page,
}: {
  label: string;
  report: Report;
  page: number;
}) {
  const [open, setOpen] = useState(false);
  const title =
    label + " · pág. " + page + (report.ocr?.includes(page) ? " · OCR" : "");
  if (!report.source) return <strong>{title}</strong>;
  return (
    <>
      <button
        type="button"
        aria-label={"Conferir " + title}
        onClick={() => setOpen(true)}
      >
        {title}
      </button>
      {open && (
        <Preview
          title={title}
          file={report.source}
          page={page}
          text={pageTexts(report)[page - 1] ?? ""}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}
