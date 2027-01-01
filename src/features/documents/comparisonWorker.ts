import { compare } from "./reviewText";
import type { Report } from "./niaReader";
// Keep the PDF blob, case metadata and source links out of the worker.
function report(texts: string[]): Report {
  return { texts, pages: [], failed: [], thin: [], skipped: [] };
}
self.onmessage = ({ data: [a, b] }: MessageEvent<[string[], string[]]>) => {
  try {
    self.postMessage(compare(report(a), report(b)));
  } catch {
    self.postMessage("limit");
  }
};
