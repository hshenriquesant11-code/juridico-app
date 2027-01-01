import { useState } from "react";
import { formatNpu } from "./number";
import { identifyAlert, eventTypes, type Link, type WatchLink } from "./push";

type Review = { npu: string; caseId: string };
type Props = {
  cases: Link[];
  watches: WatchLink[];
  onSave: (input: Review & { day: string; kind: string }) => Promise<boolean>;
};

export function PushInbox({ cases, watches, onSave }: Props) {
  const [review, show] = useState<Review | null>(null);
  const [pending, busy] = useState(false);
  const [error, fail] = useState("");
  const [result, report] = useState("");
  const selected = cases.find((c) => c.id === review?.caseId);
  function clear() {
    show(null);
    fail("");
    report("");
  }
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  return (
    <details
      className="dj-push"
      onToggle={(e) => {
        if (!e.currentTarget.open && !pending) {
          e.currentTarget.querySelector("form")?.reset();
          clear();
        }
      }}
    >
      <summary>Avisos dos tribunais por e-mail</summary>
      <p>
        Importação manual · Cole só o trecho com o número CNJ de um processo
        público. O texto é lido neste navegador e descartado após a
        identificação. A NEKA não acessa sua caixa de e-mail.
      </p>
      {!review ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            clear();
            const form = e.currentTarget;
            const input = form.elements.namedItem(
              "notice",
            ) as HTMLTextAreaElement;
            const found = identifyAlert(input.value, cases, watches);
            form.reset();
            if (found.error || !found.npu || !found.caseId) {
              fail(found.error ?? "Confira o número do processo.");
              return;
            }
            show({ npu: found.npu, caseId: found.caseId });
          }}
        >
          <label>
            Trecho do aviso ou número CNJ
            <textarea
              name="notice"
              rows={3}
              spellCheck={false}
              autoComplete="off"
              required
              placeholder="0000000-00.0000.0.00.0000"
              onChange={() => {
                fail("");
                report("");
              }}
            />
          </label>
          <button type="submit">Identificar caso</button>
        </form>
      ) : (
        <form
          key={review.npu}
          onSubmit={async (e) => {
            e.preventDefault();
            if (pending) return;
            const current = identifyAlert(review.npu, cases, watches);
            if (!selected || current.caseId !== review.caseId) {
              fail("O vínculo mudou. Identifique o caso novamente.");
              return;
            }
            const payload = new FormData(e.currentTarget);
            busy(true);
            fail("");
            try {
              const created = await onSave({
                ...review,
                day: String(payload.get("day")),
                kind: String(payload.get("kind")),
              });
              show(null);
              report(
                created
                  ? "Movimentação registrada. Consulte o histórico do caso em Movimentações processuais."
                  : "Já existe um aviso com esse processo, data e tipo no caso. Confira o histórico. Se for outro ato, registre-o manualmente.",
              );
            } catch {
              fail(
                "Não foi possível confirmar o registro. Confira o histórico e o vínculo do processo antes de repetir.",
              );
            } finally {
              busy(false);
            }
          }}
        >
          <strong>
            {formatNpu(review.npu)} ·{" "}
            {selected?.label ?? "Vínculo indisponível"}
          </strong>
          <p>
            Confira o ato no{" "}
            <a
              href="https://www.jus.br/"
              target="_blank"
              rel="noopener noreferrer"
            >
              Jus.br
            </a>{" "}
            ou no tribunal. Só o vínculo com o processo, a data e o tipo serão
            registrados no histórico da equipe. O aviso não gera ciência,
            intimação ou prazo.
          </p>
          <label>
            Data do ato
            <input
              type="date"
              name="day"
              min="1900-01-01"
              max={today}
              disabled={pending}
              required
            />
          </label>
          <label>
            Tipo de movimentação
            <select name="kind" required disabled={pending} defaultValue="">
              <option value="">Selecione o tipo</option>
              {eventTypes.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
          <label className="dj-check">
            <input type="checkbox" disabled={pending} required />
            Conferi o processo público, o caso e o ato na fonte oficial.
          </label>
          <div className="dj-actions">
            <button type="submit" disabled={pending || !selected}>
              {pending ? "Salvando…" : "Salvar no histórico"}
            </button>
            <button type="button" disabled={pending} onClick={clear}>
              Descartar
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert">
          {error}
          <span data-nia-recovery="" />
        </p>
      )}
      {result && <p role="status">{result}</p>}
    </details>
  );
}
