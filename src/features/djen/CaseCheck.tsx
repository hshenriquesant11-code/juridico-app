import { useState, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { useAuth } from "../../app/providers/useAuth";
const ordinary = [
  "Movimentação confirmada",
  "Audiência",
  "Decisão",
  "Sentença",
  "Recurso",
];
const sources = [
  {
    name: "Tribunal",
    link: "https://www.jus.br/",
    events: ordinary,
    help: "Confira a movimentação no portal do tribunal responsável.",
  },
  {
    name: "Penal",
    link: "https://www.jus.br/",
    events: ordinary,
    help: "Use o acesso autorizado do tribunal. Não inclua conteúdo de inquérito ou informação sigilosa nesta caixa compartilhada.",
  },
  {
    name: "SEEU",
    link: "https://seeu.pje.jus.br/",
    events: ["Movimentação confirmada", "Decisão", "Recurso"],
    help: "Para execução penal, verifique o processo no SEEU com sua conta autorizada.",
  },
  {
    name: "Meu INSS",
    link: "https://meu.inss.gov.br/",
    events: [
      "Requerimento protocolado",
      "Em análise",
      "Exigência",
      "Perícia agendada",
      "Deferimento",
      "Indeferimento",
      "Recurso",
    ],
    help: "Consulte o pedido administrativo no Meu INSS com autorização. A NEKA não consulta a conta gov.br.",
  },
  {
    name: "Domicílio Judicial",
    link: "https://domicilio-eletronico.pdpj.jus.br/",
    events: ["Comunicação conferida", "Citação", "Intimação"],
    help: "A abertura no portal oficial pode gerar ciência. Registre somente o que já foi conferido por pessoa autorizada.",
  },
];
export function CaseCheck({ caseId }: { caseId: string }) {
  const [source, choose] = useState(sources[0]);
  const { organization } = useOrganization();
  const { user, authClient } = useAuth();
  const cache = useQueryClient();
  const key = useRef("");
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  const save = useMutation({
    mutationFn: async (form: HTMLFormElement) => {
      const data = new FormData(form);
      if (!key.current) key.current = crypto.randomUUID();
      const { error, data: created } = await authClient!.rpc(
        "register_case_check",
        {
          p_org: organization!.id,
          p_case: caseId,
          p_source: source.name,
          p_event: data.get("event"),
          p_day: data.get("day"),
          p_next: data.get("next") || null,
          p_request: key.current,
        },
      );
      if (error || typeof created !== "boolean") throw Error();
      form.reset();
      key.current = "";
      const scheduled = !!data.get("next");
      await Promise.all([
        cache.invalidateQueries({
          queryKey: ["djen", organization!.id, user!.id],
        }),
        cache.invalidateQueries({ queryKey: ["tasks"] }),
      ]);
      return { created, scheduled };
    },
  });
  return (
    <details>
      <summary>Registrar conferência e agendar retorno</summary>
      <form
        className="dj-confirm"
        onChange={() => {
          key.current = "";
          save.reset();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!save.isPending) save.mutate(e.currentTarget);
        }}
      >
        <label>
          Fonte consultada
          <select
            disabled={save.isPending}
            value={source.name}
            onChange={(e) =>
              choose(sources.find((s) => s.name === e.target.value)!)
            }
          >
            {sources.map((s) => (
              <option key={s.name}>{s.name}</option>
            ))}
          </select>
        </label>
        <p>
          {source.help}{" "}
          <a target="_blank" rel="noopener noreferrer" href={source.link}>
            Acessar portal oficial ↗
          </a>
        </p>
        <fieldset disabled={save.isPending} key={source.name}>
          <legend>Registro manual da equipe</legend>
          <label>
            Resultado conferido
            <select name="event" required defaultValue="">
              <option value="">Selecione</option>
              {source.events.map((e) => (
                <option key={e}>{e}</option>
              ))}
            </select>
          </label>
          <label>
            Data do registro na fonte
            <input
              type="date"
              name="day"
              min="1900-01-01"
              required
              max={today}
            />
          </label>
          <label>
            Próxima conferência na agenda (opcional)
            <input type="date" min={today} name="next" />
          </label>
          <label className="dj-check">
            <input required type="checkbox" />
            Conferi o ato e posso compartilhar este registro com a equipe. O
            retorno não é um prazo calculado.
          </label>
          <button type="submit">
            {save.isPending ? "Salvando…" : "Salvar conferência"}
          </button>
        </fieldset>
        {save.isSuccess && (
          <p role="status">
            {!save.data.created
              ? "Conferência já registrada."
              : save.data.scheduled
                ? "Conferência salva e tarefa criada."
                : "Conferência salva."}
          </p>
        )}
        {save.isError && (
          <p role="alert">
            Confira o histórico antes de tentar novamente. Não foi possível
            confirmar o registro.
            <span data-nia-recovery="" />
          </p>
        )}
      </form>
    </details>
  );
}
