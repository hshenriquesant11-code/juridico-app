import { useLayoutEffect, useRef, useState } from "react";
import type { Report } from "./niaReader";

export function ScanPanel({
  report,
  compact = false,
  apply,
}: {
  report: Report;
  compact?: boolean;
  apply: (next: Report) => void;
}) {
  const initial = report.skipped[0] ?? report.thin[0] ?? 1;
  const [first, setFirst] = useState(String(initial)),
    [last, setLast] = useState(
      String(Math.min(initial + 11, report.pages.length)),
    );
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const running = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => running.current?.abort(), []);
  function cancel() {
    running.current?.abort();
    running.current = null;
    setBusy(false);
    setMessage("Leitura interrompida. O resumo anterior foi mantido.");
  }
  async function start() {
    if (running.current) return;
    const a = Number(first),
      b = Number(last);
    if (
      !Number.isInteger(a) ||
      !Number.isInteger(b) ||
      a < 1 ||
      b < a ||
      b > report.pages.length ||
      b - a >= 12
    ) {
      setMessage("Selecione de 1 a 12 páginas consecutivas dentro do PDF.");
      return;
    }
    const ctl = new AbortController();
    running.current = ctl;
    setBusy(true);
    setMessage("Preparando reconhecimento em português…");
    const timeout = setTimeout(() => {
      if (running.current === ctl) {
        cancel();
        setMessage("Tempo esgotado. Tente uma página por vez.");
      }
    }, 180000);
    try {
      const { scan } = await import("./niaOcr");
      const { next, missed } = await scan(report, a, b, ctl.signal, (msg) => {
        if (!ctl.signal.aborted) setMessage(msg);
      });
      if (ctl.signal.aborted) return;
      if (next.ocr.length > (report.ocr?.length ?? 0)) apply(next);
      setMessage(
        missed.length
          ? "Sem leitura confiável nas páginas " +
              missed.join(", ") +
              ". Confira o original."
          : "Leitura concluída. Confira nomes, datas e valores no original.",
      );
      if (b < report.pages.length) {
        setFirst(String(b + 1));
        setLast(String(Math.min(b + 12, report.pages.length)));
      }
    } catch {
      if (!ctl.signal.aborted)
        setMessage(
          "OCR indisponível. Verifique sua conexão e tente uma página por vez.",
        );
    } finally {
      clearTimeout(timeout);
      if (running.current === ctl) {
        running.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <details
      className="nia-scan"
      open={report.skipped.length === report.pages.length || undefined}
    >
      <summary>
        {compact ? "Usar OCR" : "Reconhecer texto em imagem (OCR)"}
      </summary>
      <p>
        Português · até 12 páginas por vez. O leitor é baixado da NEKA. O PDF
        fica no dispositivo. O OCR atualiza as sugestões e limpa o histórico de
        perguntas.
      </p>
      <div className="nia-range">
        <label>
          De
          <input
            type="number"
            value={first}
            min={1}
            max={report.pages.length}
            disabled={busy}
            onChange={(e) => setFirst(e.target.value)}
          />
        </label>
        <label>
          Até
          <input
            type="number"
            value={last}
            min={1}
            max={report.pages.length}
            disabled={busy}
            onChange={(e) => setLast(e.target.value)}
          />
        </label>
        <button type="button" onClick={busy ? cancel : () => void start()}>
          {busy ? "Interromper OCR" : "Executar OCR"}
        </button>
      </div>
      <p role="status">{message}</p>
    </details>
  );
}
