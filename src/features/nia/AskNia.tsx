import { useState } from "react";
import { supabase } from "../../lib/supabase/client";
import { classify } from "./intent";

export function AskNia({
  org,
  can,
}: {
  org: string;
  can: (s: string) => boolean;
}) {
  const [q, setQ] = useState(""),
    [busy, setBusy] = useState(false);
  const [reply, setReply] = useState({ topic: "", text: "" });
  return (
    <form
      className="nia-ask"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const topic = classify(q);
        if (!topic || !can(topic))
          return setReply({
            topic: "",
            text: "Pergunte sobre uma única área liberada, como tarefas ou documentos.",
          });
        setBusy(true);
        setReply({ topic: "", text: "" });
        try {
          if (!supabase) throw Error();
          const { data, error } = await supabase
            .rpc("nia_help", { p_org: org, p_topic: topic })
            .abortSignal(AbortSignal.timeout(10000));
          if (error || !data) throw Error();
          setReply({
            topic,
            text:
              data.limit === "office"
                ? "O escritório atingiu o limite de hoje."
                : data.limit
                  ? "Aguarde 15 segundos. Se já usou as 10 respostas, volte amanhã."
                  : data.answer + " • Restam " + data.remaining + " hoje.",
          });
        } catch {
          setReply({
            topic: "",
            text: "Consulta indisponível. Use os guias abaixo.",
          });
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        Pergunte à NIA
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setReply({ topic: "", text: "" });
          }}
          disabled={busy}
          maxLength={180}
          required
          autoComplete="off"
          placeholder="Como criar uma tarefa?"
        />
      </label>
      <small>
        Somente ajuda de uso. Sem dados pessoais. 10 respostas por pessoa e 50
        por escritório ao dia, com intervalo de 15 s.
      </small>
      <button type="submit" disabled={busy || !q.trim()}>
        {busy ? "Consultando…" : "Consultar NIA"}
      </button>
      <p role="status">{(!reply.topic || can(reply.topic)) && reply.text}</p>
    </form>
  );
}
