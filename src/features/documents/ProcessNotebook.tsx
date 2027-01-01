import { revisit, signal } from "./chronology";
import { useEffect, useState } from "react";
import type { CaseRecord } from "../../repositories/operationalRepository";
import type { Focus, Turn } from "./dossier";
import {
  readMemory,
  saveMemory,
  deleteMemory,
  type Archive,
  type Scope,
  type Clip,
} from "./processMemory";

type Input = {
  clips: Clip[];
  turns: Turn[];
  resume: (f?: Focus) => void;
};
type Props = {
  org: string;
  user?: string;
  cases: CaseRecord[];
  fixed?: string;
  numbers?: Set<string>[];
  input?: Input;
};
export type NotebookOptions = Omit<Props, "input">;
function compatible(numbers: Set<string>[], entry: CaseRecord) {
  const digits = entry.protocol_reference?.replace(/\D/g, "");
  return (
    digits?.length !== 20 || numbers.every((s) => !s.size || s.has(digits))
  );
}
export function ProcessNotebook({
  user,
  org,
  cases,
  fixed,
  numbers = [],
  input,
}: Props) {
  const [choice, choose] = useState("");
  const [expanded, expand] = useState(false);
  const options = cases.filter(
    (c) => c.organization_id === org && (!fixed || fixed === c.id),
  );
  if (!user || !org || !options.length) return null;
  const item = options.find((c) => c.id === (fixed || choice));
  const ok = item && compatible(numbers, item);
  return (
    <details
      className="nd-notebook"
      onToggle={(e) => expand(e.currentTarget.open)}
    >
      <summary>Memória privada por processo</summary>
      {expanded && (
        <>
          <p>
            Só você pode consultar suas anotações neste escritório. Elas ficam
            no servidor da NEKA até a exclusão. O PDF não é copiado para a
            memória.
          </p>
          <label>
            Processo da memória
            <select
              value={item?.id ?? ""}
              disabled={!!fixed}
              onChange={(e) => {
                choose(e.target.value);
                input?.resume();
              }}
            >
              <option value="">Escolha o processo</option>
              {options.map((c) => (
                <option key={c.id} value={c.id}>
                  NEK-{c.id.slice(0, 8).toUpperCase()} ·{" "}
                  {c.protocol_reference ? c.protocol_reference + " · " : ""}
                  {c.benefit_type}
                </option>
              ))}
            </select>
          </label>
          {item && !ok && (
            <p role="alert">
              O número do cadastro diverge do PDF. Confira o processo antes de
              continuar.
              <span data-nia-recovery="" />
            </p>
          )}
          {item && ok && (
            <Notebook
              key={JSON.stringify([org, user, item.id])}
              scope={{ organization_id: org, user_id: user, case_id: item.id }}
              input={input}
            />
          )}
        </>
      )}
    </details>
  );
}

function Notebook({ scope, input }: { scope: Scope; input?: Input }) {
  const [reload, setReload] = useState(0);
  const [loading, showLoad] = useState(true);
  const [fail, showFail] = useState(false);
  const [saved, setSaved] = useState<Archive | null>(null);
  const [note, setNote] = useState("");
  const [clips, setClips] = useState<Clip[]>([]);
  const [includeQuestions, include] = useState(false);
  const [dropQuestions, drop] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, ask] = useState(false);
  const [message, say] = useState("");
  const [conflict, warn] = useState(false);
  const { organization_id, user_id, case_id } = scope;
  function display(row: Archive | null) {
    setSaved(row);
    setNote(row?.payload.note ?? "");
    setClips(row?.payload.quotes ?? []);
    include(false);
    drop(false);
    ask(false);
    warn(false);
  }
  useEffect(() => {
    const controller = new AbortController();
    void readMemory({ organization_id, user_id, case_id }, controller.signal)
      .then((row) => {
        if (!controller.signal.aborted) display(row);
      })
      .catch(() => {
        if (!controller.signal.aborted) showFail(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) showLoad(false);
      });
    return () => controller.abort();
  }, [organization_id, user_id, case_id, reload]);
  function retry() {
    showLoad(true);
    showFail(false);
    say("");
    setReload((n) => n + 1);
    input?.resume();
  }
  if (loading) return <p role="status">Consultando memória…</p>;
  if (fail)
    return (
      <p role="alert">
        Não foi possível abrir a memória.{" "}
        <button type="button" onClick={retry}>
          Tentar de novo
        </button>
        <span data-nia-recovery="" />
      </p>
    );
  const old = saved?.payload;
  const questions = dropQuestions ? [] : (old?.questions ?? []);
  const addTurns = includeQuestions && input ? input.turns : [];
  const nextQuestions = [
    ...new Set([...addTurns.map((t) => t.question), ...questions]),
  ].slice(0, 8);
  const focus =
    addTurns.find((t) => t.matches.length)?.focus ??
    (dropQuestions ? undefined : old?.focus);
  const fresh =
    input?.clips.filter(
      (p) =>
        !clips.some(
          (c) => c.page === p.page && c.text === p.text && c.file === p.file,
        ),
    ) ?? [];
  async function write(remove: boolean) {
    if (busy) return;
    setBusy(true);
    say("");
    ask(false);
    try {
      if (remove && saved) {
        await deleteMemory(scope, saved.revision);
        display(null);
        input?.resume();
        say("Memória excluída.");
      } else {
        const next = await saveMemory(
          scope,
          { note: note.trim(), quotes: clips, questions: nextQuestions, focus },
          saved?.revision,
        );
        display(next);
        say("Memória salva neste processo.");
      }
    } catch {
      warn(true);
    } finally {
      setBusy(false);
    }
  }
  const canSave = note.trim() || clips.length || nextQuestions.length;
  return (
    <section aria-label="Caderno do processo">
      <p>
        {old
          ? "Salva em " + new Date(old.savedAt).toLocaleString("pt-BR")
          : "Ainda não há memória salva para este processo."}
      </p>
      {old?.quotes.length && fresh.length ? (
        <ReviewChanges history={old.quotes} current={fresh} />
      ) : null}
      <fieldset disabled={busy || conflict}>
        <label>
          Minha nota
          <textarea
            placeholder="O que ficou pendente para a próxima leitura?"
            maxLength={2000}
            value={note}
            rows={3}
            onChange={(e) => {
              setNote(e.target.value);
              say("");
            }}
          />
        </label>
        <div className="nia-controls">
          {["Hipótese", "Pendência", "Verificar fonte"].map((label) => (
            <button
              type="button"
              key={label}
              disabled={note.length + label.length + 5 > 2000}
              onClick={() => {
                setNote((note ? note + "\n" : "") + "[" + label + "] ");
                say("");
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {!!clips.length && <h4>Trechos para guardar · {clips.length}/12</h4>}
        {clips.map((c, i) => (
          <blockquote key={i}>
            <strong>
              {c.file} · pág. {c.page}
              {c.ocr ? " · OCR" : ""}
            </strong>
            <p>{c.text}</p>
            <button
              type="button"
              onClick={() => {
                setClips(clips.filter((_, j) => i !== j));
                say("");
              }}
            >
              Retirar trecho {i + 1}
            </button>
          </blockquote>
        ))}
        {!!fresh.length && (
          <button
            type="button"
            disabled={clips.length + fresh.length > 12}
            onClick={() => {
              setClips([...clips, ...fresh]);
              say("");
            }}
          >
            Incluir trechos fixados ({fresh.length})
          </button>
        )}
        {clips.length + fresh.length > 12 && (
          <p>
            Guarde até 12 trechos. Retire ou desafixe alguns antes de incluir
            outros.
          </p>
        )}
        {!!questions.length && (
          <details>
            <summary>Perguntas salvas ({questions.length})</summary>
            <ol>
              {questions.map((q, i) => (
                <li key={i}>{q}</li>
              ))}
            </ol>
          </details>
        )}
        {input && old?.focus && !dropQuestions && (
          <button
            type="button"
            onClick={() => {
              input.resume(old.focus);
              say(
                "Assunto retomado. Faça a próxima pergunta sobre os PDFs abertos.",
              );
            }}
          >
            Retomar assunto · {old.focus.terms.join(" ")}
          </button>
        )}
        {!!old?.questions.length && (
          <label>
            <input
              type="checkbox"
              checked={dropQuestions}
              onChange={(e) => {
                drop(e.target.checked);
                say("");
              }}
            />{" "}
            Retirar perguntas anteriores e assunto
          </label>
        )}
        {!!input?.turns.length && (
          <label>
            <input
              type="checkbox"
              checked={includeQuestions}
              onChange={(e) => {
                include(e.target.checked);
                say("");
              }}
            />{" "}
            Incluir perguntas desta análise e o último assunto
          </label>
        )}
        <small>
          Ao salvar, a NEKA guarda a nota, os trechos incluídos com nome do
          arquivo e página e as 8 perguntas mais recentes que você decidir
          incluir. Confira o vínculo antes de salvar. Fechar o caderno descarta
          edições não salvas.
        </small>
        <div className="nd-actions">
          <button
            type="button"
            className="nd-save"
            disabled={!canSave}
            onClick={() => void write(false)}
          >
            Salvar memória
          </button>
          {saved && !confirm && (
            <button type="button" onClick={() => ask(true)}>
              Excluir memória
            </button>
          )}
          {confirm && (
            <>
              <span>Apagar a memória deste processo?</span>
              <button type="button" onClick={() => void write(true)}>
                Confirmar exclusão
              </button>
              <button type="button" onClick={() => ask(false)}>
                Manter
              </button>
            </>
          )}
        </div>
      </fieldset>
      {conflict && (
        <p role="alert">
          Não foi possível gravar. A versão ou seu acesso pode ter mudado. Copie
          a nota antes de recarregar.{" "}
          <button type="button" onClick={retry}>
            Descartar edições e recarregar
          </button>
          <span data-nia-recovery="" />
        </p>
      )}
      <p role="status">{busy ? "Aguarde…" : message}</p>
    </section>
  );
}
function ReviewChanges({
  history,
  current,
}: {
  history: Clip[];
  current: Clip[];
}) {
  const [open, toggle] = useState(false);
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary>Comparar memória com trechos fixados</summary>
      {open && <Changes history={history} current={current} />}
    </details>
  );
}
function Changes({ history, current }: { history: Clip[]; current: Clip[] }) {
  const changes = revisit(history, current);
  return (
    <>
      <p>
        Comparação dos trechos salvos com os novos desta sessão. Confira a
        obrigação, a parte e o período nas duas fontes antes de atualizar a
        memória.
      </p>
      {!changes.length && (
        <p>Informação insuficiente para associar novos trechos ao histórico.</p>
      )}
      {changes.slice(0, 12).map(({ a, b, kind, prompt }, i) => (
        <article className="nd-relation" key={i}>
          <strong data-alert={signal(kind) === "Informação divergente"}>
            {signal(kind)} · {kind}
          </strong>
          {[a, b].map((c, j) => (
            <blockquote key={j}>
              <b>
                {j ? "Nesta leitura" : "Na memória"} · {c.file} · pág. {c.page}
                {c.ocr ? " · OCR" : ""}
              </b>
              <p>{c.text}</p>
            </blockquote>
          ))}
          <p>{prompt}</p>
        </article>
      ))}
      {changes.length > 12 && (
        <small>
          12 de {changes.length} relações. Selecione menos trechos para refinar.
        </small>
      )}
    </>
  );
}
