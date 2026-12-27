import { useState, useRef, useEffect } from "react";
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
type Turn = {
  topic: string;
  answer: string;
  remaining: number;
  generated?: string;
};
export function AskNia({
  org,
  can,
}: {
  org: string;
  can: (s: string) => boolean;
}) {
  const [q, setQ] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState(""),
    [turn, setTurn] = useState<Turn>();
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
      setNotice("");
      setTurn(undefined);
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
  async function ask() {
    if (busy || mode === "loading") return;
    const normalized = q
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[?!.]+$/, "");
    const follow =
      /^(e depois|e agora|qual o primeiro passo|por onde comeco|o que conferir|pode simplificar|explique melhor|nao entendi|como assim|mais simples|passo a passo)$/;
    if (
      /\b(dossie|memoria|retomar assunto|varios pdfs|varios documentos|argumentos?|teses?|contrapontos?|comparar|compare|contexto do caso|leitura juridica|resumir|resuma|analise|analisar|leia|resumo|ocr|escaneado|digitalizado)\b/.test(
        normalized,
      )
    ) {
      setNotice(
        can("documentos")
          ? "Abra Documentos e escolha Analisar PDF do dispositivo ou Analisar com a NIA em um PDF salvo. Em Dossiê, reúna até seis PDFs. Use Perguntar à NIA para continuar pelo mesmo assunto e fixar trechos. Fechar limpa a sessão. Com acesso a Casos e Documentos, abra Memória privada por processo, selecione o caso e escolha o que guardar. Só Salvar memória envia os itens escolhidos ao servidor. Use Retomar assunto para continuar em novos PDFs. Em Argumentos ou Comparar PDFs, escolha o par para revisão. Use OCR nas páginas escaneadas. Evite colar dados do processo aqui."
          : "A análise de PDFs requer acesso a Documentos. Em Dossiê, reúna até seis PDFs. Use Perguntar à NIA para continuar pelo mesmo assunto e fixar trechos. Fechar limpa a sessão. A memória salva exige acesso a Casos e Documentos. Em Argumentos ou Comparar PDFs, escolha o par para revisão. Use OCR nas páginas escaneadas. Evite colar dados do processo aqui.",
      );
      return;
    }
    if (/\b(prazo|prazos|vencimento)\b/.test(normalized)) {
      setNotice(
        "Não calculo prazos. Confira a fonte oficial e o termo inicial. Depois de validar a data, registre um lembrete em Tarefas.",
      );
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
        topic,
        answer: data.answer as string,
        remaining: data.remaining as number,
      };
      setQ("");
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
        setNotice("Consulta indisponível. Use os guias abaixo.");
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
            previous ? "Ex.: O que conferir?" : "Como criar uma tarefa?"
          }
        />
      </label>
      <small>
        Somente ajuda de uso. Sem dados pessoais. 10 respostas por pessoa e 50
        por escritório ao dia, com intervalo de 15 s.
      </small>
      <button type="submit" disabled={busy || mode === "loading" || !q.trim()}>
        {busy ? "Consultando…" : "Consultar NIA"}
      </button>
      <div role="status">
        {previous && (
          <>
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
        )}
        {notice && <p>{notice}</p>}
      </div>
      {previous && (
        <div className="nia-next">
          {[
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
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setTurn(undefined);
              setNotice("");
              setQ("");
            }}
          >
            Limpar conversa
          </button>
        </div>
      )}
    </form>
  );
}
