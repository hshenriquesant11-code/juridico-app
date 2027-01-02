import { useState, useRef, useEffect, type ReactNode } from "react";
import { supabase } from "../../lib/supabase/client";
import { classify } from "./intent";
import { supported, prepare, type Engine, type Style } from "./localModel";
const first: Record<string, string> = {
  tarefas: "Abra Tarefas e escolha Nova tarefa.",
  clientes: "Abra Clientes e procure o nome da pessoa.",
  documentos: "Abra Documentos e procure pelo nome do arquivo.",
  casos: "Abra Casos e localize o caso.",
  leads: "Em Leads, escolha Novo lead.",
  intimacoes: "Abra Intimações e localize a publicação.",
  financeiro: "Entre em Financeiro e confira o período.",
};
const check: Record<string, string> = {
  tarefas: "Antes de salvar, confira se o título e a data estão certos.",
  clientes: "Veja se já existe um cadastro para evitar duplicatas.",
  documentos: "Confirme se o arquivo está ligado ao caso certo.",
  casos: "Confira o cliente vinculado e a etapa atual.",
  leads: "Confira a origem do contato e os dados antes de salvar.",
  intimacoes:
    "Confira a publicação na fonte oficial antes de registrar qualquer prazo.",
  financeiro:
    "Confira se as entradas e saídas correspondem ao período selecionado.",
};
// Keep only the selected intent and approved answers, never the typed question.
type Turn = {
  request: string;
  topic: string;
  answer: string;
  remaining: number;
  generated?: string;
};
export function AskNia({
  guideNow,
  org,
  can,
  summary,
  documents,
}: {
  guideNow?: { question: string; answer: string };
  summary?: (week: boolean) => ReactNode;
  documents?: ReactNode;
  org: string;
  can: (s: string) => boolean;
}) {
  const [q, setQ] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setNotice] = useState<string | { tip: string }>(""),
    [turn, setTurn] = useState<Turn>();
  const notice =
    typeof message === "string"
      ? message
      : message.tip === guideNow?.answer
        ? message.tip
        : "";
  const [history, setHistory] = useState<Turn[]>([]);
  const [context, setContext] = useState<"day" | "week" | "docs" | "memory">();
  const agenda =
    !!summary && (can("tarefas") || can("intimacoes") || can("financeiro"));
  function clear() {
    setHistory([]);
    setTurn(undefined);
    setContext(undefined);
    setNotice("");
    setQ("");
  }
  function local(next: "day" | "week" | "docs" | "memory") {
    if (previous) setHistory((items) => [...items.slice(-4), previous]);
    setTurn(undefined);
    setQ("");
    setNotice("");
    setContext(next);
  }
  const [ready, setReady] = useState(false),
    [mode, setMode] = useState<"off" | "loading" | "on">("off"),
    [progress, setProgress] = useState(0);
  const engine = useRef<Engine | null>(null),
    op = useRef<AbortController | null>(null);
  useEffect(() => {
    let live = true;
    void supported().then((ok) => {
      if (live) setReady(ok);
    });
    return () => {
      live = false;
      op.current?.abort();
      engine.current?.destroy();
      engine.current = null;
    };
  }, []);
  const previous = turn && can(turn.topic) ? turn : undefined;
  async function activate() {
    if (mode !== "off") {
      op.current?.abort();
      engine.current?.destroy();
      engine.current = null;
      setMode("off");
      clear();
      return;
    }
    const ctl = new AbortController();
    op.current = ctl;
    setMode("loading");
    setProgress(0);
    setNotice("");
    try {
      const next = await prepare(ctl.signal, (n) => {
        if (!ctl.signal.aborted) setProgress(n);
      });
      if (ctl.signal.aborted) {
        next.destroy();
        return;
      }
      engine.current = next;
      setMode("on");
    } catch {
      if (!ctl.signal.aborted) {
        setMode("off");
        setNotice(
          "O modelo local não iniciou. Você pode continuar com o guia.",
        );
      }
    }
  }
  function showGuide(answer: string) {
    if (previous) setHistory((items) => [...items.slice(-4), previous]);
    setTurn(undefined);
    setContext(undefined);
    setNotice({ tip: answer });
  }
  async function ask() {
    if (busy || mode === "loading") return;
    const normalized = q
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[?!.]+$/, "");
    if (
      guideNow &&
      (/^(me ajuda|o que (faco|fazer) (agora|aqui)|como (uso|funciona) (isso|esta tela|essa tela)|estou perdido|estou perdida)$/.test(
        normalized,
      ) ||
        (!previous && normalized === "e agora") ||
        q.trim() === guideNow.question)
    ) {
      setQ("");
      showGuide(guideNow.answer);
      return;
    }
    const follow =
      /^(e depois|e agora|qual o primeiro passo|por onde comeco|o que conferir|pode simplificar|explique melhor|nao entendi|como assim|mais simples|passo a passo)$/;
    const compareText =
      /\b(comparar|comparo|compare|comparacao|mudou|mudaram|diferencas?)\b/.test(
        normalized,
      ) &&
      /\b(pdfs?|minutas?|contratos?|documentos?|versoes)\b/.test(normalized) &&
      !/\b(calcul\w*|contar|vence|vencera|termina|quantos dias|quando)\b/.test(
        normalized,
      );
    if (/\b(prazos?|vencimentos?)\b/.test(normalized) && !compareText) {
      setNotice(
        "Não calculo prazos. Confira a fonte oficial e o termo inicial. Depois de validar a data, registre um lembrete em Tarefas.",
      );
      return;
    }
    if (context && follow.test(normalized)) {
      if ((context === "day" || context === "week") && agenda)
        return local(context === "day" ? "week" : "day");
      if ((context === "docs" || context === "memory") && can("documentos"))
        return local("memory");
    }
    if (
      agenda &&
      /\b(hoje|dia|semana)\b/.test(normalized) &&
      !/\b(pdf|minutas?|contratos?|documentos?)\b/.test(normalized)
    ) {
      local(/semana/.test(normalized) ? "week" : "day");
      return;
    }
    if (
      compareText ||
      /\b(dossie|memoria|retomar assunto|varios pdfs|varios documentos|argumentos?|teses?|contrapontos?|comparacao|comparar|compare|minutas?|contratos?|contexto do caso|leitura juridica|resumir|resuma|analise|analisar|leia|ocr|escaneado|digitalizado)\b/.test(
        normalized,
      )
    ) {
      if (!can("documentos"))
        return setNotice("A análise de PDFs requer acesso a Documentos.");
      local(/memoria|retomar assunto/.test(normalized) ? "memory" : "docs");
      return;
    }
    if (
      agenda &&
      /\b(o que falta|por onde comeco|prioridades?|pendencias|agenda|resumo)\b/.test(
        normalized,
      ) &&
      !(previous && follow.test(normalized))
    ) {
      local("day");
      return;
    }
    const topic =
      classify(q) ??
      (q.length <= 180 && follow.test(normalized) ? previous?.topic : null);
    if (!topic || !can(topic)) {
      setNotice(
        "Posso orientar sobre o uso da NEKA. Pergunte sobre uma área liberada, sem nomes ou números.",
      );
      return;
    }
    const style: Style = /depois|agora|conferir|revisar/.test(normalized)
      ? "check"
      : /primeiro|comeco|comecar/.test(normalized)
        ? "first"
        : /simpl|entendi|melhor|assim/.test(normalized)
          ? "simple"
          : "guide";
    const ctl = new AbortController();
    op.current = ctl;
    setBusy(true);
    setNotice("");
    try {
      if (!supabase) throw Error();
      const { data, error } = await supabase
        .rpc("nia_help", { p_org: org, p_topic: topic })
        .abortSignal(AbortSignal.any([ctl.signal, AbortSignal.timeout(10000)]));
      if (ctl.signal.aborted) return;
      if (error || !data) throw Error();
      if (data.limit) {
        setNotice(
          data.limit === "office"
            ? "O escritório atingiu o limite de hoje."
            : "Aguarde 15 segundos. Se já usou as 10 respostas, volte amanhã.",
        );
        return;
      }
      if (!data.answer || !Number.isInteger(data.remaining) || !can(topic))
        throw Error();
      const approved = {
        request:
          style === "first"
            ? "Qual o primeiro passo?"
            : style === "check"
              ? "O que conferir?"
              : style === "simple"
                ? "Pode simplificar?"
                : "Ajuda · " + topic,
        topic,
        answer: data.answer as string,
        remaining: data.remaining as number,
      };
      setQ("");
      if (previous) setHistory((items) => [...items.slice(-4), previous]);
      setContext(undefined);
      setTurn(approved);
      if (engine.current) {
        try {
          const signal = AbortSignal.any([
            ctl.signal,
            AbortSignal.timeout(12000),
          ]);
          const generated = await engine.current.reply(topic, style, signal);
          if (!signal.aborted) setTurn({ ...approved, generated });
        } catch {
          if (!ctl.signal.aborted) setNotice("Usei o guia da NEKA desta vez.");
        }
      } else if (style === "first" || style === "check")
        setTurn({
          ...approved,
          answer: style === "first" ? first[topic] : check[topic],
        });
      else if (style === "simple")
        setTurn({ ...approved, answer: first[topic] + " " + check[topic] });
    } catch {
      if (!ctl.signal.aborted)
        setNotice(
          "Não consegui consultar a ajuda agora. Confira sua conexão e tente novamente ou use os atalhos disponíveis.",
        );
    } finally {
      if (!ctl.signal.aborted) setBusy(false);
    }
  }
  return (
    <form
      className="nia-ask"
      onSubmit={(e) => {
        e.preventDefault();
        void ask();
      }}
    >
      {guideNow && (
        <div className="nia-actions">
          <button
            type="button"
            disabled={busy || mode === "loading"}
            onClick={() => {
              showGuide(guideNow.answer);
            }}
          >
            {guideNow.question}
          </button>
        </div>
      )}
      {history.some((item) => can(item.topic)) && (
        <details className="nia-transcript">
          <summary>Mensagens anteriores</summary>
          {history
            .filter((item) => can(item.topic))
            .map((item, index) => (
              <div key={index}>
                <b>{item.request}</b>
                <p>{item.answer}</p>
              </div>
            ))}
        </details>
      )}
      <div className="nia-chat-answer" role="status">
        {notice && <p>{notice}</p>}
        {previous ? (
          <>
            <span className="nia-request">{previous.request}</span>
            <strong>
              {previous.generated
                ? "IA local · confira no guia"
                : "Guia da NEKA"}
            </strong>
            <p>{previous.generated || previous.answer}</p>
            {previous.generated && (
              <details>
                <summary>Ver orientação oficial</summary>
                {previous.answer}
              </details>
            )}
            <small>Restam {previous.remaining} hoje.</small>
          </>
        ) : !notice &&
          can("documentos") &&
          (context === "docs" || context === "memory") ? (
          <>
            <span className="nia-request">
              {context === "docs" ? "Revisar PDFs" : "Retomar um assunto"}
            </span>
            <p>
              Abra Documentos e escolha Analisar PDF do dispositivo para ler um
              arquivo. Para conferir uma alteração, escolha Comparar duas
              versões e selecione dois PDFs. Confira a ordem e as páginas
              originais. A comparação não calcula prazos.
            </p>
            {context === "memory" && (
              <p>
                Fechar limpa a sessão.{" "}
                {can("casos")
                  ? "Em Memória privada por processo, escolha o caso e os itens. Só Salvar memória envia a seleção ao servidor."
                  : "Salvar memória requer acesso a Casos."}
              </p>
            )}
            {documents}
          </>
        ) : null}
      </div>
      {!notice &&
        agenda &&
        (context === "day" || context === "week") &&
        summary?.(context === "week")}
      <div className="nia-composer">
        <label>
          Pergunte à NIA
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setNotice("");
            }}
            disabled={busy || mode === "loading"}
            maxLength={180}
            required
            autoComplete="off"
            placeholder={
              previous
                ? "Ex.: O que conferir?"
                : agenda
                  ? "O que tenho para hoje?"
                  : "Como usar a NEKA?"
            }
          />
        </label>
        <button
          type="submit"
          disabled={busy || mode === "loading" || !q.trim()}
        >
          {busy ? "Consultando…" : "Consultar NIA"}
        </button>
      </div>
      <small>
        Evite dados pessoais. A pergunta fica neste navegador. Guia limitado a
        10 respostas por pessoa e 50 por escritório ao dia, com intervalo de 15
        s.
      </small>
      <div className="nia-next">
        {agenda && (
          <button
            type="button"
            disabled={busy}
            onClick={() => local(context === "day" ? "week" : "day")}
          >
            {context === "day" ? "Ver semana" : "Meu dia"}
          </button>
        )}
        {can("documentos") && context !== "docs" && (
          <button type="button" disabled={busy} onClick={() => local("docs")}>
            Comparar minutas
          </button>
        )}
        {previous &&
          [
            "Qual o primeiro passo?",
            "O que conferir?",
            "Pode simplificar?",
          ].map((label) => (
            <button
              key={label}
              type="button"
              disabled={busy}
              onClick={() => {
                setQ(label);
                setNotice("");
              }}
            >
              {label}
            </button>
          ))}
        {(previous || notice || context || history.length > 0) && (
          <button type="button" disabled={busy} onClick={clear}>
            Limpar conversa
          </button>
        )}
      </div>
      {ready && (
        <div>
          <button disabled={busy} type="button" onClick={() => void activate()}>
            {mode === "on"
              ? "Desativar IA local"
              : mode === "loading"
                ? "Cancelar preparação · " + progress + "%"
                : "Ativar IA local"}
          </button>
          {mode === "off" && (
            <small>
              Opcional. O navegador pode baixar vários GB de modelos. Prefira
              Wi-Fi.
            </small>
          )}
        </div>
      )}
    </form>
  );
}
