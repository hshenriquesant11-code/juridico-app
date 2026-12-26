import { selectPage, type Hit } from "./niaSummary";
import workerUrl from "pdfjs-dist/legacy/build/pdf.worker.min.mjs?url";
export type Report = {
  pages: Hit[][];
  source?: Blob;
  texts?: string[];
  ocr?: number[];
  uncertain?: number[];
  skipped: number[];
  thin: number[];
  failed: number[];
};
export class ReadError extends Error {}
const max = 20 * 1024 * 1024;
export async function readPdf(
  input: File | string,
  signal: AbortSignal,
  progress: (msg: string) => void,
): Promise<Report> {
  signal.throwIfAborted();
  let file: Blob;
  if (typeof input === "string") {
    const response = await fetch(input, {
      signal,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok)
      throw new ReadError(
        "Não foi possível acessar o arquivo. Atualize a lista e confira sua permissão.",
      );
    file = await response.blob();
  } else file = input;
  if (!file.size || file.size > max)
    throw new ReadError("Escolha um PDF não vazio de até 20 MB.");
  return withPdf(file, signal, async (doc) => {
    const texts: string[] = [];
    const result: Report = {
      source: file,
      texts,
      pages: [],
      skipped: [],
      thin: [],
      failed: [],
    };
    let total = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      signal.throwIfAborted();
      progress("Lendo página " + n + " de " + doc.numPages + "…");
      let text: string;
      try {
        const page = await doc.getPage(n);
        try {
          const content = await page.getTextContent();
          text = content.items
            .map((item) => ("str" in item ? item.str : ""))
            .join(" ")
            .trim();
        } finally {
          page.cleanup();
        }
      } catch {
        signal.throwIfAborted();
        result.failed.push(n);
        texts.push("");
        result.pages.push([]);
        continue;
      }
      texts.push(text);
      total += text.length;
      if (text.length > 200000 || total > 8000000)
        throw new ReadError(
          "Texto muito extenso. Divida o PDF em partes menores.",
        );
      const letters = text.match(/\p{L}/gu)?.length ?? 0;
      if (!letters) result.skipped.push(n);
      else if (letters < 45 || text.includes("�")) result.thin.push(n);
      result.pages.push(letters ? selectPage(text, n) : []);
    }
    signal.throwIfAborted();
    if (result.failed.length === doc.numPages)
      throw new ReadError(
        "Falha na extração de todas as páginas. Confira o PDF original.",
      );

    return result;
  });
}
export async function withPdf<T>(
  file: Blob,
  signal: AbortSignal,
  run: (doc: import("pdfjs-dist").PDFDocumentProxy) => Promise<T>,
) {
  signal.throwIfAborted();
  const data = new Uint8Array(await file.arrayBuffer());
  if (!new TextDecoder().decode(data.subarray(0, 1024)).includes("%PDF-"))
    throw new ReadError("O arquivo não parece ser um PDF válido.");
  signal.throwIfAborted();
  const pdf = await import("pdfjs-dist/legacy/build/pdf.mjs");
  signal.throwIfAborted();
  pdf.GlobalWorkerOptions.workerSrc = workerUrl;
  const task = pdf.getDocument({
    data,
    disableFontFace: true,
    useWorkerFetch: false,
    useWasm: false,
    stopAtErrors: true,
    verbosity: 0,
  });
  const cancel = () => {
    void task.destroy().catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    const doc = await task.promise;
    if (doc.numPages > 600)
      throw new ReadError(
        "O limite é de 600 páginas por análise. Divida o PDF em partes.",
      );
    return await run(doc);
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException")
      throw new ReadError(
        "PDF protegido por senha. Use uma cópia autorizada sem senha.",
      );
    throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
    if (!task.destroyed) await task.destroy().catch(() => {});
  }
}
