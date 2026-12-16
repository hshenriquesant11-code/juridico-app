import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useAuth } from "../../app/providers/useAuth";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { PushInbox } from "./PushInbox";
import { formatNpu } from "./number";

function useOffice() {
  const { authClient, user } = useAuth();
  const { organization } = useOrganization();
  const cache = useQueryClient();
  const org = organization!.id;
  const key = ["djen", org, user!.id];
  return {
    org,
    client: authClient!,
    user: user!.id,
    key,
    cache,
    refresh: () => cache.invalidateQueries({ queryKey: key }),
  };
}
const states =
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split(
    " ",
  );
export function BarForm() {
  const { org, client, refresh } = useOffice();
  const [registration, setRegistration] = useState("");
  const [uf, setUf] = useState("");
  const oab = registration.toUpperCase().trim().replace(/^0+/, "");
  const add = useMutation({
    mutationFn: async () => {
      const { error } = await client
        .from("djen_watches")
        .insert({ organization_id: org, oab, uf });
      if (error) throw error;
    },
    onSuccess: async () => {
      setRegistration("");
      setUf("");
      await refresh();
    },
  });
  return (
    <details>
      <summary>Acompanhar pela OAB</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          add.mutate();
        }}
      >
        <p>
          A seccional identifica sua inscrição. A busca inclui outros estados
          quando a publicação cita essa mesma OAB. Cadastre separadamente cada
          inscrição suplementar. A equipe verá as intimações encontradas, mesmo
          sem caso cadastrado.
        </p>
        <label>
          Seccional
          <select required value={uf} onChange={(e) => setUf(e.target.value)}>
            <option value="">UF</option>
            {states.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Inscrição da OAB
          <input
            value={registration}
            onChange={(e) => setRegistration(e.target.value)}
            placeholder="12345"
            maxLength={10}
            required
          />
        </label>
        <label key={uf + registration} className="dj-check">
          <input type="checkbox" required />
          Tenho autorização para acompanhar esta inscrição e compartilhar os
          resultados com o escritório.
        </label>
        <button
          type="submit"
          disabled={add.isPending || !uf || !/^[1-9]\d{0,8}[A-Z]?$/.test(oab)}
        >
          Acompanhar OAB
        </button>
        {add.isError && (
          <p role="alert">
            Falha no cadastro. Verifique se essa inscrição já está na lista.
          </p>
        )}
        {add.isSuccess && (
          <p role="status">
            Inscrição cadastrada. Aguarde a primeira consulta.
          </p>
        )}
      </form>
    </details>
  );
}

export function Deadline({
  source,
  task,
}: {
  source: string;
  task: string | null;
}) {
  const { client, org, cache, refresh } = useOffice();
  const save = useMutation({
    mutationFn: async (data: FormData) => {
      const { error } = await client.rpc("schedule_djen_task", {
        p_org: org,
        p_source: source,
        p_title: data.get("title"),
        p_date: data.get("due"),
      });
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all([
        refresh(),
        cache.invalidateQueries({ queryKey: ["tasks", org] }),
        cache.invalidateQueries({ queryKey: ["dashboard", org] }),
      ]);
    },
  });
  if (task || save.isSuccess)
    return <Link to="/tarefas">Ver prazo nas tarefas</Link>;
  return (
    <details>
      <summary>Agendar prazo</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(new FormData(e.currentTarget));
        }}
      >
        <p>
          A data escolhida aparecerá na agenda e nas tarefas de alta prioridade.
          Confira a contagem na fonte oficial.
        </p>
        <label>
          Tarefa
          <input
            name="title"
            minLength={3}
            maxLength={160}
            required
            defaultValue={"Conferir intimação DJEN #" + source}
          />
        </label>
        <label>
          Vencimento conferido
          <input type="date" name="due" required />
        </label>
        <button disabled={save.isPending} type="submit">
          Adicionar à agenda
        </button>
        {save.isError && (
          <p role="alert">
            Confira se a intimação já tem uma tarefa ou foi cancelada.
          </p>
        )}
      </form>
    </details>
  );
}
type Options = {
  institution: boolean;
  email: boolean;
  whatsapp: boolean;
  movements: boolean;
};
type Personal = { email_enabled: boolean; whatsapp_enabled: boolean };
type External = {
  rows: { id: string; status: string; date: string }[];
  restricted: number;
};
type Item = {
  id: string;
  movement_day: string;
  summary: string;
  provider: string;
};
type CaseChoice = { id: string; label: string; protocol?: string | null };
type Linkable = {
  id: string;
  case_id: string | null;
  npu: string | null;
  enabled: boolean;
};
const date = (value: string) => value.split("-").reverse().join("/");
export function OfficeTools({
  cases,
  watches,
  canEdit,
}: {
  cases: CaseChoice[];
  watches: Linkable[];
  canEdit: boolean;
}) {
  const { org, client, key, refresh, user } = useOffice();
  const [caseId, selectCase] = useState("");
  async function invoke<T>(action: string, watch?: string) {
    const { data, error } = await client.functions.invoke("judicial-center", {
      body: { org, action, watch },
    });
    if (error || !data) throw new Error();
    return data as T;
  }
  const capabilities = useQuery({
    queryKey: [...key, "capabilities"],
    queryFn: () => invoke<Options>("capabilities"),
    retry: false,
    enabled: !!client.functions,
  });
  const caps = capabilities.data;
  const prefs = useQuery({
    queryKey: [...key, "settings"],
    queryFn: async () => {
      const { data, error } = await client
        .from("judicial_preferences")
        .select("email_enabled,whatsapp_enabled")
        .eq("organization_id", org)
        .eq("user_id", user)
        .maybeSingle();
      if (error) throw error;
      return (data ?? {
        email_enabled: false,
        whatsapp_enabled: false,
      }) as Personal;
    },
  });
  const save = useMutation({
    mutationFn: async (value: Personal) => {
      const { error } = await client
        .from("judicial_preferences")
        .upsert(
          { organization_id: org, user_id: user, ...value },
          { onConflict: "organization_id,user_id" },
        );
      if (error) throw error;
    },
    onSuccess: refresh,
  });
  const list = useMutation({
    mutationFn: () => invoke<External>("institution"),
  });
  const moves = useQuery({
    queryKey: [...key, "moves", caseId],
    enabled: !!caseId,
    queryFn: async () => {
      const { data, error } = await client
        .from("case_movements")
        .select("id,movement_day,summary,provider")
        .eq("organization_id", org)
        .eq("case_id", caseId)
        .order("movement_day", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return (data ?? []) as Item[];
    },
  });
  const record = useMutation({
    mutationFn: async (form: HTMLFormElement) => {
      const f = new FormData(form);
      const { error } = await client.from("case_movements").insert({
        organization_id: org,
        case_id: caseId,
        movement_day: f.get("day"),
        summary: f.get("summary"),
      });
      if (error) throw error;
      form.reset();
    },
    onSuccess: refresh,
  });
  const sync = useMutation({
    mutationFn: (watch: string) =>
      invoke<{ count: number }>("movements", watch),
    onSuccess: refresh,
  });
  return (
    <section>
      <h2>Ferramentas do escritório</h2>
      {canEdit && (
        <PushInbox
          cases={cases}
          watches={watches}
          onSave={async ({ caseId, npu, day, kind }) => {
            const { data, error } = await client.rpc("record_court_alert", {
              p_org: org,
              p_case: caseId,
              p_npu: npu,
              p_day: day,
              p_kind: kind,
            });
            if (error || typeof data !== "boolean")
              throw new Error("Falha ao registrar aviso");
            await refresh();
            return data;
          }}
        />
      )}
      <details>
        <summary>Movimentações processuais</summary>
        <p>
          Para verificar os andamentos nos sistemas integrados, abra o Jus.br e
          selecione “Consultar Processo”. Confira também o portal do tribunal.
          Você pode registrar aqui a movimentação conferida para a equipe. A
          lista exibe os últimos 50 registros do caso.
        </p>
        <a href="https://www.jus.br/" target="_blank" rel="noopener noreferrer">
          Consultar processos no Jus.br ↗
        </a>
        <label>
          Caso para consulta
          <select
            disabled={record.isPending || sync.isPending}
            value={caseId}
            onChange={(e) => {
              selectCase(e.target.value);
              record.reset();
              sync.reset();
            }}
          >
            <option value="">Escolha um caso</option>
            {cases.map((c) => (
              <option value={c.id} key={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {caseId && (
          <div key={caseId}>
            {caps?.movements ? (
              watches
                .filter((w) => w.enabled && w.case_id === caseId && w.npu)
                .map((w) => (
                  <button
                    key={w.id}
                    disabled={sync.isPending}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Consultar os 20 últimos movimentos indexados no Escavador? Esta consulta pode consumir créditos.",
                        )
                      )
                        sync.mutate(w.id);
                    }}
                  >
                    Consultar Escavador · {formatNpu(w.npu!)}
                  </button>
                ))
            ) : (
              <p>
                A importação automática de andamentos está desativada. A busca
                de intimações públicas no DJEN é independente.
              </p>
            )}
            {sync.isSuccess && (
              <p role="status">
                {sync.data.count} registros recebidos antes da remoção de
                duplicatas.
              </p>
            )}
            {canEdit && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  record.mutate(e.currentTarget);
                }}
              >
                <label>
                  Data da movimentação
                  <input name="day" type="date" required />
                </label>
                <label>
                  Descrição breve
                  <input
                    name="summary"
                    placeholder="Ex. Juntada de petição"
                    minLength={2}
                    maxLength={240}
                    required
                  />
                </label>
                <button type="submit" disabled={record.isPending}>
                  Registrar movimentação
                </button>
              </form>
            )}
            {(moves.isError || record.isError || sync.isError) && (
              <p role="alert">
                Operação indisponível. Confira suas permissões e o limite de
                consultas.
              </p>
            )}
            {moves.data?.length === 0 && <p>Sem movimentações registradas.</p>}
            {moves.data?.map((x) => (
              <article key={x.id}>
                <strong>
                  {date(x.movement_day)} · {x.summary}
                </strong>
                <small>
                  {x.provider === "manual" ? "Registro manual" : "Escavador"}
                </small>
              </article>
            ))}
          </div>
        )}
      </details>
      <details
        onToggle={(e) => {
          if (!e.currentTarget.open) list.reset();
        }}
      >
        <summary>Domicílio Judicial Eletrônico</summary>
        <p>
          Prefere acessar como pessoa física? Use o portal oficial. A abertura
          do conteúdo pode gerar ciência e iniciar um prazo. A NEKA não abre
          documentos automaticamente.
        </p>
        <a
          href="https://domicilio-eletronico.pdpj.jus.br/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Abrir portal do CNJ ↗
        </a>
        {caps?.institution ? (
          <>
            <p>
              Homologação institucional · até 50 comunicações dos últimos seis
              dias. A consulta exibe apenas identificadores, datas e estados
              nesta sessão.
            </p>
            <button disabled={list.isPending} onClick={() => list.mutate()}>
              Consultar lista de homologação
            </button>
            {list.isError && (
              <p role="alert">
                Falha na consulta. Confira diretamente no portal oficial.
              </p>
            )}
            {list.data && (
              <>
                <p>
                  {list.data.rows.length} visíveis · {list.data.restricted}{" "}
                  restritas ou sem classificação.
                </p>
                {list.data.rows.map((r) => (
                  <p key={r.id}>
                    {date(r.date)} · {r.id} · {r.status}
                  </p>
                ))}
              </>
            )}
          </>
        ) : (
          <p>
            Consulta integrada indisponível para esta conta. A habilitação
            institucional depende das credenciais do CNJ.
          </p>
        )}
      </details>
      <details>
        <summary>Meus avisos por e-mail e WhatsApp</summary>
        <p>
          Receba avisos de novas publicações ou alterações e lembretes na
          véspera dos prazos agendados aqui. Enviamos um aviso genérico, sem
          dados do processo.
        </p>
        {capabilities.isError && (
          <p role="alert">
            Falha ao verificar canais. Tente novamente mais tarde.
          </p>
        )}
        {prefs.isError && <p role="alert">Falha ao consultar preferências.</p>}
        {prefs.data &&
          (["email", "whatsapp"] as const).map((channel) => {
            const field =
              channel === "email" ? "email_enabled" : "whatsapp_enabled";
            const active = prefs.data![field];
            return (
              <article key={channel}>
                <div>
                  <strong>
                    {channel === "email"
                      ? "E-mail confirmado"
                      : "WhatsApp verificado"}
                  </strong>
                  <p>
                    {!caps?.[channel]
                      ? "Envio indisponível · requer configuração e contato verificado"
                      : active
                        ? "Autorizado"
                        : "Desativado"}
                  </p>
                </div>
                <button
                  disabled={save.isPending || (!active && !caps?.[channel])}
                  onClick={() =>
                    save.mutate({ ...prefs.data!, [field]: !active })
                  }
                >
                  {active ? "Desativar avisos" : "Autorizar avisos"}
                </button>
              </article>
            );
          })}
        {save.isError && <p role="alert">Preferências não salvas.</p>}
      </details>
    </section>
  );
}
