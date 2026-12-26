import { createWorker } from "tesseract.js";
import workerPath from "tesseract.js/dist/worker.min.js?url";
import corePath from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";

import { withPdf, type Report } from "./niaReader";
import { selectPage } from "./niaSummary";

export async function scan(
  report: Report,
  first: number,
  last: number,
  signal: AbortSignal,
  status: (s: string) => void,
) {
  const file = report.source;
  if (
    !file ||
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    first < 1 ||
    last < first ||
    last > report.pages.length ||
    last - first >= 12
  )
    throw Error();
  signal.throwIfAborted();
  const worker = await createWorker("por", 1, {
    langPath: "/ocr/por-v1",
    gzip: false,
    workerPath,
    corePath,
    workerBlobURL: false,
    cacheMethod: "none",
    errorHandler: () => {},
  });
  const cancel = () => {
    void worker.terminate();
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    const next = {
      ...report,
      texts: [...(report.texts ?? [])],
      pages: report.pages.slice(),
      ocr: [...(report.ocr ?? [])],
      uncertain: [...(report.uncertain ?? [])],
    };
    const missed: number[] = [];
    await withPdf(file, signal, async (doc) => {
      for (let n = first; n <= last; n++) {
        signal.throwIfAborted();
        if (report.ocr?.includes(n)) continue;
        status("Reconhecendo página " + n + " de " + last + "…");
        const canvas = document.createElement("canvas");
        try {
          const page = await doc.getPage(n);
          try {
            const unit = page.getViewport({ scale: 1 });
            const scale = Math.min(3, 2200 / Math.max(unit.width, unit.height));
            const viewport = page.getViewport({ scale });
            canvas.width = Math.ceil(viewport.width);
            canvas.height = Math.ceil(viewport.height);
            const job = page.render({ canvas, viewport, background: "white" });
            const stop = () => job.cancel();
            signal.addEventListener("abort", stop, { once: true });
            try {
              await job.promise;
            } finally {
              signal.removeEventListener("abort", stop);
            }
            signal.throwIfAborted();
            const { data: result } = await worker.recognize(canvas);
            signal.throwIfAborted();
            const text = result.text.trim();
            if (
              !/\p{L}{2}/u.test(text) ||
              text.length > 200000 ||
              result.confidence < 20
            ) {
              missed.push(n);
              continue;
            }
            // Preserve native text if the image also contains a text layer.
            const native = report.texts?.[n - 1] ?? "";
            const combined =
              native && !report.ocr?.includes(n) && native.trim() !== text
                ? native + "\n" + text
                : text;

            next.texts[n - 1] = combined;
            next.pages[n - 1] = selectPage(combined, n);
            next.ocr.push(n);
            if (result.confidence < 75) next.uncertain.push(n);
            for (const key of ["thin", "skipped", "failed"] as const)
              next[key] = next[key].filter((p) => p !== n);
          } finally {
            page.cleanup();
          }
        } catch {
          signal.throwIfAborted();
          missed.push(n);
        } finally {
          canvas.width = canvas.height = 0;
        }
      }
    });
    if (next.texts.reduce((sum, s) => sum + s.length, 0) > 8000000)
      throw Error();
    return { next, missed };
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!signal.aborted) cancel();
  }
}
