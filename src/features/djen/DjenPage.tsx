import { ProcessSearch } from "./ProcessSearch";
import { useSearchParams } from "react-router-dom";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { useAuth } from "../../app/providers/useAuth";
import { formatNpu, normalizeNpu } from "./number";
import type { Notice } from "../../../supabase/functions/_shared/djen";
import { BarForm, Deadline, OfficeTools } from "./Tools";
import { courtGroups } from "./courts";
import "./djen.css";

type Watch = {
  id: string;
  case_id: string | null;
  npu: string | null;
  oab: string | null;
  uf: string | null;
  enabled: boolean;
  created_at: string;
  checked_at: string | null;
  through_day: string | null;
  failed: boolean;
};
type Entry = Notice & {
  task_id: string | null;
  watch_id: string;
  reviewed: boolean;
};
type Case = {
  id: string;
  benefit_type: string;
  protocol_reference: string | null;
  clients: { full_name: string } | null;
};
const date = (d: string) => d.split("-").reverse().join("/");
const stamp = (s: string) =>
  new Date(s).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    dateStyle: "short",
    timeStyle: "short",
  });
function status(w: Watch, now: number) {
  if (!w.enabled) return "Pausado";
  if (w.failed) return "Falha na consulta. Confira o DJEN.";
  if (now - Date.parse(w.checked_at ?? w.created_at) > 7200000)
    return "Consulta atrasada. Confira o DJEN.";
  if (!w.checked_at || !w.through_day) return "Aguardando primeira consulta";
  return "Consultado até " + date(w.through_day);
}
export default function DjenPage() {
  const { organization } = useOrganization();
  const { user } = useAuth();
  const [params] = useSearchParams();
  const originId = params.get("caso") ?? "";
  return organization ? (
    <Inbox
      key={organization.id + user?.id + originId}
      org={organization.id}
      role={organization.role}
      originId={originId}
    />
  ) : null;
}
function Inbox({
  org,
  role,
  originId,
}: {
  org: string;
  role: string;
  originId: string;
}) {
  const { authClient: client, user } = useAuth();
  const manager = ["admin", "owner"].includes(role);
  const cache = useQueryClient();
  const key = ["djen", org, user?.id];
  const [draft, setDraft] = useState<{
    number: string;
    caseId?: string;
  } | null>(null);
  const [reviewed, showReviewed] = useState(false);
  const [page, setPage] = useState(0);
  const [court, setCourt] = useState("");
  const [search, setSearch] = useState("");
  const [processFilter, setProcessFilter] = useState("");
  const [invalidFilter, setInvalidFilter] = useState(false);
  const filtered = Boolean(court || processFilter);
  const watches = useQuery({
    queryKey: [...key, "watches"],
    refetchInterval: 120000,
    queryFn: async () => {
      const all: Watch[] = [];
      for (let offset = 0; ; offset += 250) {
        const { data, error } = await client!
          .from("djen_watches")
          .select(
            "id,case_id,npu,oab,uf,enabled,created_at,checked_at,through_day,failed",
          )
          .eq("organization_id", org)
          .order("id")
          .range(offset, offset + 249);
        if (error) throw error;
        all.push(...(data ?? []));
        if (!data || data.length < 250) return all;
      }
    },
  });
  const cases = useQuery({
    queryKey: [...key, "cases"],
    queryFn: async () => {
      const all: Case[] = [];
      for (let offset = 0; ; offset += 250) {
        const { data, error } = await client!
          .from("cases")
          .select(
            "id,benefit_type,protocol_reference,clients!cases_client_organization_fkey(full_name)",
          )
          .eq("organization_id", org)
          .order("id")
          .range(offset, offset + 249);
        if (error) throw error;
        all.push(...((data ?? []) as unknown as Case[]));
        if (!data || data.length < 250) return all;
      }
    },
  });
  const { byId, byNpu } = useMemo(() => {
    const byId = new Map<string, Case>();
    const byNpu = new Map<string, string[]>();
    for (const c of cases.data ?? []) {
      byId.set(c.id, c);
      const n = normalizeNpu(c.protocol_reference ?? "");
      if (!n) continue;
      const ids = byNpu.get(n) ?? [];
      ids.push(c.id);
      byNpu.set(n, ids);
    }
    return { byId, byNpu };
  }, [cases.data]);
  const watchesById = useMemo(
    () => new Map(watches.data?.map((w) => [w.id, w])),
    [watches.data],
  );
  const originNpu = normalizeNpu(byId.get(originId)?.protocol_reference ?? "");
  function matched(n: string) {
    if (n && n === originNpu) return originId;
    const ids = byNpu.get(n);
    return ids?.length === 1 ? ids[0] : undefined;
  }
  const initial = formatNpu(originNpu);
  const number = draft?.number ?? initial;
  const npu = normalizeNpu(number);
  const candidates = byNpu.get(npu) ?? [];
  const ambiguous = candidates.length > 1;
  const selection = draft?.caseId ?? matched(npu) ?? "";
  const caseId =
    byId.has(selection) && (!ambiguous || candidates.includes(selection))
      ? selection
      : "";
  const inbox = useQuery({
    queryKey: [...key, "inbox", reviewed, court, processFilter, page],
    refetchInterval: 120000,
    queryFn: async () => {
      let request = client!
        .from("djen_notices")
        .select(
          "watch_id,source_id,task_id,process_number,court,unit_name,available_on,certificate,canceled,reviewed",
        )
        .eq("organization_id", org)
        .eq("reviewed", reviewed);
      if (court) request = request.eq("court", court);
      if (processFilter) request = request.eq("process_number", processFilter);
      const { data, error } = await request
        .order("available_on", { ascending: false })
        .order("watch_id")
        .order("source_id")
        .range(page * 20, page * 20 + 20);
      if (error) throw error;
      return (data ?? []) as Entry[];
    },
  });
  const edit = useMutation({
    mutationFn: async (
      action:
        | { kind: "add" }
        | { kind: "toggle"; watch: Watch }
        | { kind: "review"; row: Entry },
    ) => {
      let result;
      if (action.kind === "add") {
        result = await client!
          .from("djen_watches")
          .insert({ organization_id: org, case_id: caseId, npu })
          .select("id")
          .single();
      } else if (action.kind === "toggle") {
        result = await client!
          .from("djen_watches")
          .update({ enabled: !action.watch.enabled })
          .eq("organization_id", org)
          .eq("id", action.watch.id)
          .select("id")
          .single();
      } else {
        result = await client!
          .from("djen_notices")
          .update({ reviewed: !action.row.reviewed })
          .eq("organization_id", org)
          .eq("watch_id", action.row.watch_id)
          .eq("source_id", action.row.source_id)
          .select("source_id")
          .single();
      }
      if (result.error) throw result.error;
    },
    onSuccess: async (_, action) => {
      if (action.kind === "add") {
        setDraft({ caseId: "", number: "" });
      }
      if (action.kind === "review" && inbox.data?.length === 1)
        setPage(Math.max(0, page - 1));
      await cache.invalidateQueries({ queryKey: key });
    },
  });
  const duplicate = watches.data?.some((w) => w.npu === npu);
  const label = (c?: Case) =>
    c
      ? [c.clients?.full_name, c.benefit_type, c.protocol_reference]
          .filter(Boolean)
          .join(" · ")
      : "Caso indisponível";
  function noticeLabel(row: Entry) {
    const watch = watchesById.get(row.watch_id);
    if (watch?.oab)
      return "Recebida pela OAB · Sem caso vinculado à inscrição.";
    if (watches.isPending || cases.isPending)
      return "Consultando vínculo com o caso…";
    if (!watch?.case_id || !watch.npu || watch.npu !== row.process_number)
      return "Vínculo com o caso não confirmado.";
    return label(byId.get(watch.case_id));
  }
  const trouble = watches.isError || cases.isError || inbox.isError;
  const busy = edit.isPending;
  const canAdd =
    manager &&
    !!caseId &&
    !!npu &&
    !duplicate &&
    !trouble &&
    !busy &&
    !watches.isPending &&
    !cases.isPending;
  return (
    <section className="feature-page djen">
      <header className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-dot" /> DIÁRIO DE JUSTIÇA ELETRÔNICO
            NACIONAL
          </div>
          <h1>Intimações</h1>
        </div>
        <a
          href="https://comunica.pje.jus.br/"
          target="_blank"
          rel="noopener noreferrer"
        >
          Consultar DJEN ↗
        </a>
      </header>
      <ProcessSearch
        org={org}
        key={initial}
        initial={initial}
        manager={manager}
        matched={matched}
        follow={(n) => setDraft({ number: formatNpu(n) })}
      />
      <aside>
        <strong>Intimações públicas de todo o Brasil</strong>
        <p>
          Buscamos por processo ou OAB nos órgãos que publicam no DJEN. A caixa
          não reúne todos os andamentos nem comunicações pessoais. Confira o
          destinatário, o tribunal e o Domicílio Judicial Eletrônico. A revisão
          é interna e a data de disponibilização não indica o prazo.
        </p>
      </aside>
      {trouble && (
        <p role="alert">
          Consulta indisponível. Verifique as fontes oficiais.{" "}
          <button onClick={() => cache.invalidateQueries({ queryKey: key })}>
            Tentar novamente
          </button>
        </p>
      )}
      {edit.isError && (
        <p role="alert">
          Não foi possível salvar. Atualize a página e confira as permissões e o
          número do processo.
        </p>
      )}
      <section id="caixa-equipe">
        <h2>Caixa do escritório</h2>
        <p id="dj-review-scope">
          Marcar uma intimação como conferida tira a publicação da lista de
          pendências de toda a equipe. Para desfazer, abra “Conferidas” e
          selecione “Voltar para conferência”.
        </p>
        <p>
          Estes filtros mostram apenas os registros já recebidos. Para fazer uma
          nova consulta, use Consultar agora.
        </p>
        <div className="dj-actions">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              aria-pressed={v === reviewed}
              onClick={() => {
                showReviewed(v);
                setPage(0);
              }}
            >
              {v ? "Conferidas" : "Por conferir"}
            </button>
          ))}
        </div>
        <form
          className="dj-national"
          aria-label="Filtrar intimações"
          onSubmit={(event) => {
            event.preventDefault();
            const value = search.trim();
            const parsed = normalizeNpu(value);
            if (value && !parsed) {
              setInvalidFilter(true);
              return;
            }
            setInvalidFilter(false);
            setSearch(parsed ? formatNpu(parsed) : "");
            setProcessFilter(parsed);
            setPage(0);
          }}
        >
          <label>
            Tribunal ou órgão
            <select
              value={court}
              onChange={(e) => {
                setCourt(e.target.value);
                setPage(0);
              }}
            >
              <option value="">Todos os tribunais</option>
              {Object.entries(courtGroups).map(([group, list]) => (
                <optgroup label={group} key={group}>
                  {list.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label>
            Processo na caixa
            <input
              value={search}
              maxLength={25}
              placeholder="Número CNJ completo"
              aria-invalid={invalidFilter}
              aria-describedby={invalidFilter ? "dj-filter-error" : undefined}
              onChange={(e) => {
                setSearch(e.target.value);
                setInvalidFilter(false);
              }}
            />
          </label>
          <button type="submit">Filtrar processo</button>
          {(filtered || search) && (
            <button
              type="button"
              onClick={() => {
                setCourt("");
                setSearch("");
                setProcessFilter("");
                setInvalidFilter(false);
                setPage(0);
              }}
            >
              Limpar filtros
            </button>
          )}
        </form>
        {invalidFilter && (
          <p id="dj-filter-error" role="alert">
            Número inválido. Confira os dígitos do processo. A busca anterior
            foi mantida.
          </p>
        )}
        {filtered && (
          <p role="status">
            Filtro da caixa ·{" "}
            {[court, processFilter && formatNpu(processFilter)]
              .filter(Boolean)
              .join(" · ")}
            . O acompanhamento continua para todos os cadastros ativos.
          </p>
        )}
        {inbox.isPending && <p role="status">Carregando intimações…</p>}
        {!trouble && inbox.data?.length === 0 && (
          <p>
            {filtered
              ? "Nenhuma intimação nesta lista com esses filtros. Confira também o estado dos acompanhamentos e as fontes oficiais."
              : "Nenhum registro nesta lista. Verifique abaixo quando cada processo ou inscrição foi consultado."}
          </p>
        )}
        {inbox.data?.slice(0, 20).map((row) => (
          <article key={row.watch_id + row.source_id}>
            <div>
              <strong>
                {row.canceled ? "Cancelamento informado · " : ""}
                {row.court} ·{" "}
                {row.process_number
                  ? formatNpu(row.process_number)
                  : "Processo"}
              </strong>
              <p>
                {row.unit_name} · Disponibilização em {date(row.available_on)} ·
                DJEN #{row.source_id}
              </p>
              <p>{noticeLabel(row)}</p>
              {row.certificate && (
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={
                    "https://comunicaapi.pje.jus.br/api/v1/comunicacao/" +
                    encodeURIComponent(row.certificate) +
                    "/certidao"
                  }
                >
                  Abrir certidão oficial ↗
                </a>
              )}
            </div>
            {(manager || role === "lawyer") && (
              <button
                disabled={busy}
                aria-describedby="dj-review-scope"
                onClick={() => edit.mutate({ kind: "review", row })}
              >
                {row.reviewed
                  ? "Voltar para conferência"
                  : "Marcar como conferida"}
              </button>
            )}
            {(manager || role === "lawyer") && !row.canceled && (
              <Deadline source={row.source_id} task={row.task_id} />
            )}
            {row.canceled && row.task_id && (
              <p role="alert">
                Revise a tarefa vinculada. O cancelamento não altera a agenda
                automaticamente.
              </p>
            )}
          </article>
        ))}
        <div className="dj-actions">
          {page > 0 && (
            <button onClick={() => setPage(page - 1)}>Anterior</button>
          )}
          {(inbox.data?.length ?? 0) > 20 && (
            <button onClick={() => setPage(page + 1)}>Próxima</button>
          )}
        </div>
      </section>
      <section>
        <h2>Processos e inscrições acompanhados</h2>
        {manager && <BarForm />}
        {watches.data?.length === 0 && (
          <p>O escritório ainda não acompanha processos pelo DJEN.</p>
        )}
        {watches.data?.map((w) => (
          <article key={w.id}>
            <div>
              <strong>
                {w.npu ? formatNpu(w.npu) : "OAB/" + w.uf + " " + w.oab}
              </strong>
              {w.case_id && <p>{label(byId.get(w.case_id))}</p>}
              <b>{status(w, watches.dataUpdatedAt)}</b>
              {w.checked_at && (
                <p>
                  Última consulta concluída em {stamp(w.checked_at)} (Brasília)
                  {w.through_day ? " · até " + date(w.through_day) : ""}
                </p>
              )}
            </div>
            {manager && (
              <button
                disabled={busy}
                onClick={() => edit.mutate({ kind: "toggle", watch: w })}
              >
                {w.enabled ? "Pausar" : "Retomar"}
              </button>
            )}
          </article>
        ))}
        {manager ? (
          <form
            id="acompanhar-caso"
            onSubmit={(e) => {
              e.preventDefault();
              if (canAdd) edit.mutate({ kind: "add" });
            }}
          >
            <h3>Acompanhar processo público</h3>
            <p>
              Escolha um caso cadastrado em Casos, confira o número e confirme
              abaixo. Se o protocolo for um número CNJ, ele será preenchido
              automaticamente.
            </p>
            <label>
              Caso do escritório
              <select
                required
                value={caseId}
                disabled={busy}
                aria-describedby={ambiguous ? "dj-case-choice" : undefined}
                onChange={(e) => {
                  const id = e.target.value;
                  const ref = normalizeNpu(
                    byId.get(id)?.protocol_reference ?? "",
                  );
                  setDraft({
                    caseId: id,
                    number: ref ? formatNpu(ref) : caseId ? "" : number,
                  });
                }}
              >
                <option value="">Selecione o caso</option>
                {cases.data?.map((c) => (
                  <option key={c.id} value={c.id}>
                    {label(c)}
                  </option>
                ))}
              </select>
            </label>
            {ambiguous && (
              <p id="dj-case-choice" role="status">
                Este número CNJ aparece em mais de um caso.{" "}
                {caseId
                  ? "Confira o caso selecionado antes de autorizar."
                  : "Escolha o caso correto para iniciar o acompanhamento."}
              </p>
            )}
            <label>
              Número CNJ
              <input
                required
                value={number}
                disabled={busy}
                onChange={(e) =>
                  setDraft({
                    number: e.target.value,
                    caseId: draft?.caseId ?? "",
                  })
                }
                placeholder="0000000-00.0000.0.00.0000"
                maxLength={25}
              />
            </label>
            {number && !npu && (
              <p role="status">Confira os 20 dígitos do número CNJ.</p>
            )}
            {duplicate && (
              <p role="status">Processo já cadastrado neste escritório.</p>
            )}
            <label key={caseId + number} className="dj-check">
              <input type="checkbox" required />
              Confirmo que o processo é público e autorizo a consulta periódica
              deste número no DJEN.
            </label>
            <p>
              A primeira busca começa 13 dias antes do cadastro. Acompanhe o
              estado da consulta acima.
            </p>
            <button disabled={!canAdd} type="submit">
              Iniciar acompanhamento
            </button>
          </form>
        ) : (
          <p>
            Proprietários e administradores gerenciam os processos acompanhados.
          </p>
        )}
      </section>
      <OfficeTools
        cases={(cases.data ?? []).map((c) => ({
          id: c.id,
          label: label(c),
          protocol: c.protocol_reference,
        }))}
        watches={watches.data ?? []}
        canEdit={manager || role === "lawyer"}
      />
    </section>
  );
}
