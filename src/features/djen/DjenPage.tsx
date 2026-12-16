import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { useAuth } from "../../app/providers/useAuth";
import { formatNpu, normalizeNpu } from "./number";
import type { Notice } from "../../../supabase/functions/_shared/djen";
import { BarForm, Deadline, OfficeTools } from "./Tools";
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
  return organization ? (
    <Inbox
      key={organization.id + user?.id}
      org={organization.id}
      role={organization.role}
    />
  ) : null;
}
function Inbox({ org, role }: { org: string; role: string }) {
  const { authClient: client, user } = useAuth();
  const manager = ["admin", "owner"].includes(role);
  const cache = useQueryClient();
  const key = ["djen", org, user?.id];
  const [caseId, choose] = useState("");
  const [number, setNumber] = useState("");
  const [reviewed, showReviewed] = useState(false);
  const [page, setPage] = useState(0);
  const npu = normalizeNpu(number);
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
  const inbox = useQuery({
    queryKey: [...key, "inbox", reviewed, page],
    refetchInterval: 120000,
    queryFn: async () => {
      const { data, error } = await client!
        .from("djen_notices")
        .select(
          "watch_id,source_id,task_id,process_number,court,unit_name,available_on,certificate,canceled,reviewed",
        )
        .eq("organization_id", org)
        .eq("reviewed", reviewed)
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
        choose("");
        setNumber("");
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
      : "Caso";
  const trouble = watches.isError || cases.isError || inbox.isError;
  const busy = edit.isPending;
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
      <aside>
        Intimações públicas por processo ou OAB. Confira a quem cada publicação
        se destina. Confira os canais oficiais, inclusive o Domicílio Judicial
        Eletrônico. A data de disponibilização não indica o prazo. A revisão é
        interna ao escritório.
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
      <section>
        <h2>Caixa do escritório</h2>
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
        {inbox.isPending && <p role="status">Carregando intimações…</p>}
        {!trouble && inbox.data?.length === 0 && (
          <p>
            Nenhum registro nesta lista. Verifique abaixo quando cada processo
            foi consultado.
          </p>
        )}
        {inbox.data?.slice(0, 20).map((row) => {
          const w =
            watches.data?.find((x) => x.npu === row.process_number) ??
            watches.data?.find((x) => x.id === row.watch_id);
          return (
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
                  {row.unit_name} · Disponibilização em {date(row.available_on)}{" "}
                  · DJEN #{row.source_id}
                </p>
                {w?.case_id && (
                  <p>{label(cases.data?.find((c) => c.id === w.case_id))}</p>
                )}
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
          );
        })}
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
              {w.case_id && (
                <p>{label(cases.data?.find((c) => c.id === w.case_id))}</p>
              )}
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
            onSubmit={(e) => {
              e.preventDefault();
              if (npu && caseId && !duplicate) edit.mutate({ kind: "add" });
            }}
          >
            <h3>Acompanhar processo público</h3>
            <label>
              Caso do escritório
              <select
                required
                value={caseId}
                disabled={busy}
                onChange={(e) => {
                  choose(e.target.value);
                  setNumber(
                    formatNpu(
                      normalizeNpu(
                        cases.data?.find((c) => c.id === e.target.value)
                          ?.protocol_reference ?? "",
                      ),
                    ),
                  );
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
            <label>
              Número CNJ
              <input
                required
                value={number}
                disabled={busy}
                onChange={(e) => setNumber(e.target.value)}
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
            <button
              disabled={
                busy ||
                !caseId ||
                !npu ||
                duplicate ||
                trouble ||
                watches.isPending
              }
              type="submit"
            >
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
        cases={(cases.data ?? []).map((c) => ({ id: c.id, label: label(c) }))}
        watches={watches.data ?? []}
        canEdit={manager || role === "lawyer"}
      />
    </section>
  );
}
