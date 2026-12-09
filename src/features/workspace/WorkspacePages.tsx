import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "../../components/ui/Icon";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { benefitTypes } from "../../types/benefits";
import {
  convertLeadToClient,
  createCase,
  createLead,
  createClientRecord,
  createTask,
  deleteCase,
  deleteClient,
  deleteLead,
  deleteTask,
  getCases,
  getClients,
  getLeads,
  getTasks,
  getOrganizationPracticeAreas,
  enableOrganizationPracticeArea,
  disableOrganizationPracticeArea,
  updateCaseStage,
  type PracticeAreaRecord,
  updateClientStatus,
  updateLeadStatus,
  updateTaskStatus,
  type CaseStageDb,
  type LeadStatusDb,
  type TaskStatusDb,
} from "../../repositories/operationalRepository";
import { useAuth } from "../../app/providers/useAuth";
import { supabase } from "../../lib/supabase/client";
import { TeamManagementPanel } from "../team/TeamManagement";

type Tone = "lavender" | "mint" | "peach" | "blue";

const leadStatusLabels: Record<LeadStatusDb, string> = {
  new: "Novo",
  contacted: "Contatado",
  qualified: "Qualificado",
  converted: "Convertido",
  lost: "Perdido",
};
const caseStageLabels: Record<CaseStageDb, string> = {
  triage: "Triagem",
  documents: "Análise documental",
  administrative: "Administrativo",
  judicial: "Judicial",
  concluded: "Concluído",
  archived: "Arquivado",
};
const priorityLabels = { low: "Baixa", medium: "Média", high: "Alta" } as const;

function PageHeading({
  eyebrow = "NEKA · GESTÃO JURÍDICA",
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="feature-heading">
      <div>
        <div className="eyebrow">
          <span className="eyebrow-dot" />
          {eyebrow}
        </div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}

function SearchField({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <label className="feature-search">
      <Icon name="search" size={16} />
      <span className="sr-only">Buscar registros</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
      />
    </label>
  );
}

function EmptyResults({ noun }: { noun: string }) {
  return (
    <div className="empty-state">
      <strong>Nenhum {noun} encontrado</strong>
      <span>Cadastre o primeiro registro ou ajuste sua busca.</span>
    </div>
  );
}

function LoadingState({ noun }: { noun: string }) {
  return (
    <p className="route-loading" role="status">
      Carregando {noun}…
    </p>
  );
}

function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="empty-state" role="alert">
      <strong>Não foi possível carregar os dados</strong>
      <span>{message}</span>
      <button className="text-button" type="button" onClick={onRetry}>
        Tentar novamente
      </button>
    </div>
  );
}

function ErrorMessage({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <p className="mt-3 text-sm text-red-700" role="alert">
      {error.message}
    </p>
  );
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toLocaleUpperCase("pt-BR");
}

function tone(index: number): Tone {
  return (["lavender", "mint", "peach", "blue"] as const)[index % 4];
}

function invalidateWorkspace(
  queryClient: ReturnType<typeof useQueryClient>,
  organizationId: string,
) {
  void queryClient.invalidateQueries({
    queryKey: ["dashboard", organizationId],
  });
}

export function LeadsPage() {
  const { organization } = useOrganization();
  const organizationId = organization?.id ?? "";
  const queryClient = useQueryClient();
  const [queryText, setQueryText] = useState("");
  const [status, setStatus] = useState("Todos");
  const [showForm, setShowForm] = useState(false);
  const leadsQuery = useQuery({
    queryKey: ["leads", organizationId],
    queryFn: () => getLeads(organizationId),
    enabled: Boolean(organizationId),
  });
  const createMutation = useMutation({
    mutationFn: (input: {
      name: string;
      phone: string;
      email: string;
      benefit_interest: string;
      origin: string;
      notes: string;
    }) => createLead(organizationId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["leads", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
      setShowForm(false);
    },
  });
  const statusMutation = useMutation({
    mutationFn: ({
      id,
      nextStatus,
    }: {
      id: string;
      nextStatus: LeadStatusDb;
    }) => updateLeadStatus(organizationId, id, nextStatus),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["leads", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
    },
  });
  const convertMutation = useMutation({
    mutationFn: (id: string) => convertLeadToClient(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["leads", organizationId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["clients", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
    },
  });
  const removeMutation = useMutation({
    mutationFn: (id: string) => deleteLead(organizationId, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["leads", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
    },
  });

  const leads = useMemo(() => leadsQuery.data ?? [], [leadsQuery.data]);
  const rows = useMemo(() => {
    const normalized = queryText.trim().toLocaleLowerCase("pt-BR");
    return leads.filter((lead) => {
      const matches =
        !normalized ||
        [
          lead.name,
          lead.origin,
          lead.benefit_interest ?? "",
          lead.email ?? "",
          lead.phone ?? "",
        ].some((value) =>
          value.toLocaleLowerCase("pt-BR").includes(normalized),
        );
      return matches && (status === "Todos" || lead.status === status);
    });
  }, [leads, queryText, status]);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await createMutation.mutateAsync({
      name: String(form.get("name") ?? ""),
      phone: String(form.get("phone") ?? ""),
      email: String(form.get("email") ?? ""),
      benefit_interest: String(form.get("benefit_interest") ?? ""),
      origin: String(form.get("origin") ?? "Outro"),
      notes: String(form.get("notes") ?? ""),
    });
  }

  return (
    <section className="feature-page">
      <PageHeading
        title="Leads"
        description="Organize novos contatos e acompanhe cada oportunidade de atendimento."
        action={
          <button
            className="primary-button"
            type="button"
            onClick={() => setShowForm((value) => !value)}
          >
            <Icon name="plus" size={16} /> {showForm ? "Fechar" : "Novo lead"}
          </button>
        }
      />
      {showForm && (
        <form
          className="panel feature-panel mb-5 grid gap-4 p-5 md:grid-cols-2"
          onSubmit={(event) => void handleCreate(event)}
        >
          <h2 className="text-base font-semibold md:col-span-2">
            Cadastrar lead
          </h2>
          <label className="text-sm">
            Nome completo
            <input
              className="field-input"
              name="name"
              required
              minLength={3}
              maxLength={120}
            />
          </label>
          <label className="text-sm">
            Telefone
            <input
              className="field-input"
              name="phone"
              type="tel"
              maxLength={24}
            />
          </label>
          <label className="text-sm">
            E-mail
            <input
              className="field-input"
              name="email"
              type="email"
              maxLength={254}
            />
          </label>
          <label className="text-sm">
            Benefício de interesse
            <select className="field-input" name="benefit_interest">
              <option value="">Não informado</option>
              {benefitTypes.map((benefit) => (
                <option key={benefit}>{benefit}</option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Origem
            <select className="field-input" name="origin">
              <option>Indicação</option>
              <option>Site</option>
              <option>Instagram</option>
              <option>Outro</option>
            </select>
          </label>
          <label className="text-sm md:col-span-2">
            Observações administrativas
            <textarea
              className="field-input"
              name="notes"
              rows={2}
              maxLength={500}
            />
            <span className="block text-xs text-amber-700">
              Não inclua CPF, dados de saúde, laudos, dados bancários ou
              informações sensíveis.
            </span>
          </label>
          <div className="flex gap-3 md:col-span-2">
            <button
              className="primary-button"
              type="submit"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? "Salvando…" : "Salvar lead"}
            </button>
            <button
              className="text-button"
              type="button"
              onClick={() => setShowForm(false)}
            >
              Cancelar
            </button>
          </div>
          <ErrorMessage error={createMutation.error} />
        </form>
      )}
      <div className="panel feature-panel">
        <div className="feature-toolbar">
          <SearchField
            value={queryText}
            onChange={setQueryText}
            placeholder="Buscar por nome, origem ou benefício..."
          />
          <label className="filter-select-label">
            <span>Status</span>
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="Todos">Todos</option>
              <option value="new">Novo</option>
              <option value="contacted">Contatado</option>
              <option value="qualified">Qualificado</option>
              <option value="converted">Convertido</option>
              <option value="lost">Perdido</option>
            </select>
          </label>
          <span className="result-count">
            {rows.length} de {leads.length} registros
          </span>
        </div>
        {leadsQuery.isPending ? (
          <LoadingState noun="leads" />
        ) : leadsQuery.isError ? (
          <ErrorState
            message={leadsQuery.error.message}
            onRetry={() => void leadsQuery.refetch()}
          />
        ) : (
          <div className="table-wrap">
            <table className="feature-table">
              <thead>
                <tr>
                  <th>CONTATO</th>
                  <th>ORIGEM</th>
                  <th>BENEFÍCIO</th>
                  <th>STATUS</th>
                  <th>AÇÕES</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((lead, index) => (
                  <tr key={lead.id}>
                    <td>
                      <div className="lead-person">
                        <span className={`person-avatar avatar-${tone(index)}`}>
                          {initials(lead.name)}
                        </span>
                        <div>
                          <strong>{lead.name}</strong>
                          <small className="block text-xs text-slate-500">
                            {lead.phone ||
                              lead.email ||
                              "Sem contato informado"}
                          </small>
                        </div>
                      </div>
                    </td>
                    <td>{lead.origin}</td>
                    <td>{lead.benefit_interest || "Não informado"}</td>
                    <td>
                      <select
                        className="status-select"
                        aria-label={`Status de ${lead.name}`}
                        value={lead.status}
                        disabled={lead.status === "converted"}
                        onChange={(event) =>
                          statusMutation.mutate({
                            id: lead.id,
                            nextStatus: event.target.value as LeadStatusDb,
                          })
                        }
                      >
                        {Object.entries(leadStatusLabels)
                          .filter(([value]) => value !== "converted")
                          .map(([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ))}
                      </select>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        {lead.status !== "converted" &&
                          lead.status !== "lost" && (
                            <button
                              className="text-button"
                              type="button"
                              disabled={convertMutation.isPending}
                              onClick={() => convertMutation.mutate(lead.id)}
                            >
                              Converter
                            </button>
                          )}
                        <button
                          className="text-button text-red-700"
                          type="button"
                          disabled={removeMutation.isPending}
                          onClick={() => {
                            if (window.confirm(`Excluir o lead ${lead.name}?`))
                              removeMutation.mutate(lead.id);
                          }}
                        >
                          Excluir
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <EmptyResults noun="lead" />}
          </div>
        )}
        <ErrorMessage
          error={
            statusMutation.error ??
            convertMutation.error ??
            removeMutation.error
          }
        />
      </div>
    </section>
  );
}

export function ClientsPage() {
  const { organization } = useOrganization();
  const organizationId = organization?.id ?? "";
  const queryClient = useQueryClient();
  const [queryText, setQueryText] = useState("");
  const [showForm, setShowForm] = useState(false);
  const clientsQuery = useQuery({
    queryKey: ["clients", organizationId],
    queryFn: () => getClients(organizationId),
    enabled: Boolean(organizationId),
  });
  const createMutation = useMutation({
    mutationFn: (input: {
      full_name: string;
      phone: string;
      email: string;
      city: string;
      state: string;
    }) => createClientRecord(organizationId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["clients", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
      setShowForm(false);
    },
  });
  const removeMutation = useMutation({
    mutationFn: (id: string) => deleteClient(organizationId, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["clients", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
    },
  });
  const statusMutation = useMutation({
    mutationFn: ({
      id,
      status,
    }: {
      id: string;
      status: "active" | "inactive";
    }) => updateClientStatus(organizationId, id, status),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["clients", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
    },
  });
  const clients = useMemo(() => clientsQuery.data ?? [], [clientsQuery.data]);
  const rows = useMemo(
    () =>
      clients.filter((client) =>
        [
          client.full_name,
          client.phone ?? "",
          client.email ?? "",
          client.city ?? "",
        ].some((value) =>
          value
            .toLocaleLowerCase("pt-BR")
            .includes(queryText.trim().toLocaleLowerCase("pt-BR")),
        ),
      ),
    [clients, queryText],
  );

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await createMutation.mutateAsync({
      full_name: String(form.get("full_name") ?? ""),
      phone: String(form.get("phone") ?? ""),
      email: String(form.get("email") ?? ""),
      city: String(form.get("city") ?? ""),
      state: String(form.get("state") ?? ""),
    });
  }

  return (
    <section className="feature-page">
      <PageHeading
        title="Clientes"
        description="Consulte os cadastros e acompanhe o relacionamento com cada pessoa atendida."
        action={
          <button
            className="primary-button"
            type="button"
            onClick={() => setShowForm((value) => !value)}
          >
            <Icon name="plus" size={16} />{" "}
            {showForm ? "Fechar" : "Novo cliente"}
          </button>
        }
      />
      {showForm && (
        <form
          className="panel feature-panel mb-5 grid gap-4 p-5 md:grid-cols-2"
          onSubmit={(event) => void handleCreate(event)}
        >
          <h2 className="text-base font-semibold md:col-span-2">
            Cadastrar cliente
          </h2>
          <label className="text-sm">
            Nome completo
            <input
              className="field-input"
              name="full_name"
              required
              minLength={3}
              maxLength={120}
            />
          </label>
          <label className="text-sm">
            Telefone
            <input
              className="field-input"
              name="phone"
              type="tel"
              maxLength={24}
            />
          </label>
          <label className="text-sm">
            E-mail
            <input
              className="field-input"
              name="email"
              type="email"
              maxLength={254}
            />
          </label>
          <label className="text-sm">
            Cidade
            <input className="field-input" name="city" maxLength={100} />
          </label>
          <label className="text-sm">
            UF
            <input
              className="field-input"
              name="state"
              maxLength={2}
              pattern="[A-Za-z]{2}"
            />
          </label>
          <p className="text-xs text-amber-700 md:col-span-2">
            Não cadastre CPF, NIT/PIS, senha gov.br, informações bancárias,
            laudos ou dados de saúde nesta versão.
          </p>
          <div className="flex gap-3 md:col-span-2">
            <button
              className="primary-button"
              type="submit"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? "Salvando…" : "Salvar cliente"}
            </button>
            <button
              className="text-button"
              type="button"
              onClick={() => setShowForm(false)}
            >
              Cancelar
            </button>
          </div>
          <ErrorMessage error={createMutation.error} />
        </form>
      )}
      <div className="panel feature-panel">
        <div className="feature-toolbar">
          <SearchField
            value={queryText}
            onChange={setQueryText}
            placeholder="Buscar cliente por nome, telefone ou e-mail..."
          />
          <span className="result-count">{rows.length} clientes</span>
        </div>
        {clientsQuery.isPending ? (
          <LoadingState noun="clientes" />
        ) : clientsQuery.isError ? (
          <ErrorState
            message={clientsQuery.error.message}
            onRetry={() => void clientsQuery.refetch()}
          />
        ) : (
          <div className="table-wrap">
            <table className="feature-table">
              <thead>
                <tr>
                  <th>CLIENTE</th>
                  <th>TELEFONE</th>
                  <th>E-MAIL</th>
                  <th>LOCALIDADE</th>
                  <th>STATUS</th>
                  <th>AÇÕES</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((client, index) => (
                  <tr key={client.id}>
                    <td>
                      <div className="lead-person">
                        <span className={`person-avatar avatar-${tone(index)}`}>
                          {initials(client.full_name)}
                        </span>
                        <strong>{client.full_name}</strong>
                      </div>
                    </td>
                    <td>{client.phone || "—"}</td>
                    <td>{client.email || "—"}</td>
                    <td>
                      {[client.city, client.state]
                        .filter(Boolean)
                        .join(" / ") || "—"}
                    </td>
                    <td>
                      <span className="soft-badge">
                        {client.status === "active" ? "Ativo" : "Inativo"}
                      </span>
                    </td>
                    <td>
                      <div className="flex gap-2">
                        <button
                          className="text-button"
                          type="button"
                          onClick={() =>
                            statusMutation.mutate({
                              id: client.id,
                              status:
                                client.status === "active"
                                  ? "inactive"
                                  : "active",
                            })
                          }
                        >
                          {client.status === "active" ? "Inativar" : "Reativar"}
                        </button>
                        <button
                          className="text-button text-red-700"
                          type="button"
                          onClick={() => {
                            if (window.confirm(`Excluir ${client.full_name}?`))
                              removeMutation.mutate(client.id);
                          }}
                        >
                          Excluir
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <EmptyResults noun="cliente" />}
          </div>
        )}
        <ErrorMessage error={removeMutation.error ?? statusMutation.error} />
      </div>
    </section>
  );
}

export function CasesPage() {
  const { organization } = useOrganization();
  const organizationId = organization?.id ?? "";
  const queryClient = useQueryClient();
  const [queryText, setQueryText] = useState("");
  const [stageFilter, setStageFilter] = useState("Todos");
  const [showForm, setShowForm] = useState(false);
  const casesQuery = useQuery({
    queryKey: ["cases", organizationId],
    queryFn: () => getCases(organizationId),
    enabled: Boolean(organizationId),
  });
  const clientsQuery = useQuery({
    queryKey: ["clients", organizationId],
    queryFn: () => getClients(organizationId),
    enabled: Boolean(organizationId),
  });
  const practiceAreasQuery = useQuery({
    queryKey: ["practice-area-settings", organizationId],
    queryFn: () => getOrganizationPracticeAreas(organizationId),
    enabled: Boolean(organizationId),
  });
  const createMutation = useMutation({
    mutationFn: (input: {
      client_id: string;
      practice_area_code: string;
      benefit_type: string;
      protocol_reference: string;
    }) => createCase(organizationId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["cases", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
      setShowForm(false);
    },
  });
  const stageMutation = useMutation({
    mutationFn: ({ id, stage }: { id: string; stage: CaseStageDb }) =>
      updateCaseStage(organizationId, id, stage),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["cases", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
    },
  });
  const removeMutation = useMutation({
    mutationFn: (id: string) => deleteCase(organizationId, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["cases", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
    },
  });
  const cases = useMemo(() => casesQuery.data ?? [], [casesQuery.data]);
  const clients = useMemo(() => clientsQuery.data ?? [], [clientsQuery.data]);
  const practiceAreas = useMemo<PracticeAreaRecord[]>(
    () => (practiceAreasQuery.data ?? []).filter((area) => area.is_enabled),
    [practiceAreasQuery.data],
  );
  const practiceAreaByCode = useMemo(
    () =>
      new Map(
        (practiceAreasQuery.data ?? []).map(
          (area) => [area.code, area] as const,
        ),
      ),
    [practiceAreasQuery.data],
  );
  const clientById = useMemo(
    () => new Map(clients.map((client) => [client.id, client])),
    [clients],
  );
  const rows = useMemo(
    () =>
      cases.filter((item) => {
        const clientName = clientById.get(item.client_id)?.full_name ?? "";
        const normalized = queryText.trim().toLocaleLowerCase("pt-BR");
        const matches =
          !normalized ||
          [
            item.id,
            item.benefit_type,
            practiceAreaByCode.get(item.practice_area_code)?.name ??
              item.practice_area_code,
            item.protocol_reference ?? "",
            clientName,
          ].some((value) =>
            value.toLocaleLowerCase("pt-BR").includes(normalized),
          );
        return (
          matches && (stageFilter === "Todos" || item.stage === stageFilter)
        );
      }),
    [cases, clientById, practiceAreaByCode, queryText, stageFilter],
  );
  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await createMutation.mutateAsync({
      client_id: String(form.get("client_id") ?? ""),
      practice_area_code: String(form.get("practice_area_code") ?? ""),
      benefit_type: String(form.get("benefit_type") ?? ""),
      protocol_reference: String(form.get("protocol_reference") ?? ""),
    });
  }
  return (
    <section className="feature-page">
      <PageHeading
        title="Casos"
        description="Organize casos de todas as áreas jurídicas habilitadas no escritório."
        action={
          <button
            className="primary-button"
            type="button"
            onClick={() => setShowForm((value) => !value)}
            disabled={
              clients.length === 0 ||
              practiceAreasQuery.isPending ||
              practiceAreas.length === 0
            }
          >
            <Icon name="plus" size={16} /> {showForm ? "Fechar" : "Novo caso"}
          </button>
        }
      />
      {showForm && (
        <form
          className="panel feature-panel mb-5 grid gap-4 p-5 md:grid-cols-2"
          onSubmit={(event) => void handleCreate(event)}
        >
          <h2 className="text-base font-semibold md:col-span-2">
            Cadastrar caso
          </h2>
          <label className="text-sm">
            Cliente
            <select
              className="field-input"
              name="client_id"
              required
              defaultValue=""
            >
              {" "}
              <option value="" disabled>
                Selecione…
              </option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.full_name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Área jurídica
            <select
              className="field-input"
              name="practice_area_code"
              required
              defaultValue=""
              disabled={practiceAreas.length === 0}
            >
              <option value="" disabled>
                Selecione a área…
              </option>
              {practiceAreas.map((area) => (
                <option key={area.code} value={area.code}>
                  {area.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Assunto do caso
            <input
              className="field-input"
              name="benefit_type"
              required
              minLength={2}
              maxLength={120}
              placeholder="Ex.: Reclamação trabalhista, cobrança contratual…"
            />
          </label>
          <label className="text-sm">
            Protocolo ou referência (opcional)
            <input
              className="field-input"
              name="protocol_reference"
              maxLength={120}
            />
          </label>
          {practiceAreas.length === 0 && (
            <p className="documents-alert md:col-span-2" role="status">
              Nenhuma área jurídica está habilitada. Um proprietário ou
              administrador pode ativá-las em Configurações.
            </p>
          )}
          <p className="text-xs text-amber-700 md:col-span-2">
            Não armazene documentos, laudos, dados de saúde ou informações
            sigilosas no campo assunto. Esta tela não calcula prazos jurídicos.
          </p>
          <div className="flex gap-3 md:col-span-2">
            <button
              className="primary-button"
              type="submit"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? "Salvando…" : "Salvar caso"}
            </button>
            <button
              className="text-button"
              type="button"
              onClick={() => setShowForm(false)}
            >
              Cancelar
            </button>
          </div>
          <ErrorMessage error={createMutation.error} />
        </form>
      )}
      <div className="panel feature-panel">
        <div className="feature-toolbar">
          <SearchField
            value={queryText}
            onChange={setQueryText}
            placeholder="Buscar por referência, cliente ou assunto..."
          />
          <label className="filter-select-label">
            <span>Etapa</span>
            <select
              value={stageFilter}
              onChange={(event) => setStageFilter(event.target.value)}
            >
              <option value="Todos">Todas</option>
              {Object.entries(caseStageLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <span className="result-count">{rows.length} casos</span>
        </div>
        {casesQuery.isPending ||
        clientsQuery.isPending ||
        practiceAreasQuery.isPending ? (
          <LoadingState noun="casos" />
        ) : casesQuery.isError || practiceAreasQuery.isError ? (
          <ErrorState
            message={
              casesQuery.error?.message ??
              practiceAreasQuery.error?.message ??
              "Não foi possível carregar os casos."
            }
            onRetry={() => void casesQuery.refetch()}
          />
        ) : (
          <div className="table-wrap">
            <table className="feature-table">
              <thead>
                <tr>
                  <th>REFERÊNCIA</th>
                  <th>CLIENTE</th>
                  <th>ÁREA / ASSUNTO</th>
                  <th>ETAPA</th>
                  <th>ATUALIZADO</th>
                  <th>AÇÕES</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong className="table-primary-text">
                        NEK-{item.id.slice(0, 8).toUpperCase()}
                      </strong>
                      {item.protocol_reference && (
                        <small className="block text-xs text-slate-500">
                          {item.protocol_reference}
                        </small>
                      )}
                    </td>
                    <td>
                      {clientById.get(item.client_id)?.full_name ??
                        "Cliente indisponível"}
                    </td>
                    <td>
                      <strong className="table-primary-text">
                        {practiceAreaByCode.get(item.practice_area_code)
                          ?.name ?? item.practice_area_code}
                      </strong>
                      <small className="block text-xs text-slate-500">
                        {item.benefit_type}
                      </small>
                    </td>
                    <td>
                      <select
                        className="status-select"
                        aria-label={`Etapa do caso ${item.id}`}
                        value={item.stage}
                        onChange={(event) =>
                          stageMutation.mutate({
                            id: item.id,
                            stage: event.target.value as CaseStageDb,
                          })
                        }
                      >
                        {Object.entries(caseStageLabels).map(
                          ([value, label]) => (
                            <option key={value} value={value}>
                              {label}
                            </option>
                          ),
                        )}
                      </select>
                    </td>
                    <td>{formatDate(item.updated_at)}</td>
                    <td>
                      <button
                        className="text-button text-red-700"
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              "Excluir este caso? Tarefas vinculadas precisam ser removidas antes.",
                            )
                          )
                            removeMutation.mutate(item.id);
                        }}
                      >
                        Excluir
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <EmptyResults noun="caso" />}
          </div>
        )}
        <ErrorMessage error={stageMutation.error ?? removeMutation.error} />
      </div>
    </section>
  );
}

export function TasksPage() {
  const { organization } = useOrganization();
  const organizationId = organization?.id ?? "";
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"all" | "open" | "completed">("all");
  const [showForm, setShowForm] = useState(false);
  const tasksQuery = useQuery({
    queryKey: ["tasks", organizationId],
    queryFn: () => getTasks(organizationId),
    enabled: Boolean(organizationId),
  });
  const clientsQuery = useQuery({
    queryKey: ["clients", organizationId],
    queryFn: () => getClients(organizationId),
    enabled: Boolean(organizationId),
  });
  const casesQuery = useQuery({
    queryKey: ["cases", organizationId],
    queryFn: () => getCases(organizationId),
    enabled: Boolean(organizationId),
  });
  const createMutation = useMutation({
    mutationFn: (input: {
      title: string;
      due_date: string;
      priority: "low" | "medium" | "high";
      client_id: string;
      case_id: string;
    }) => createTask(organizationId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tasks", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
      setShowForm(false);
    },
  });
  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TaskStatusDb }) =>
      updateTaskStatus(organizationId, id, status),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tasks", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
    },
  });
  const removeMutation = useMutation({
    mutationFn: (id: string) => deleteTask(organizationId, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tasks", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
    },
  });
  const tasks = tasksQuery.data ?? [];
  const clients = clientsQuery.data ?? [];
  const cases = casesQuery.data ?? [];
  const rows = tasks.filter(
    (task) =>
      filter === "all" ||
      (filter === "completed"
        ? task.status === "completed"
        : task.status === "pending" || task.status === "in_progress"),
  );
  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await createMutation.mutateAsync({
      title: String(form.get("title") ?? ""),
      due_date: String(form.get("due_date") ?? ""),
      priority: String(form.get("priority") ?? "medium") as
        "low" | "medium" | "high",
      client_id: String(form.get("client_id") ?? ""),
      case_id: String(form.get("case_id") ?? ""),
    });
  }
  return (
    <section className="feature-page">
      <PageHeading
        title="Tarefas"
        description="Priorize atividades e acompanhe os próximos compromissos do escritório."
        action={
          <button
            className="primary-button"
            type="button"
            onClick={() => setShowForm((value) => !value)}
          >
            <Icon name="plus" size={16} /> {showForm ? "Fechar" : "Nova tarefa"}
          </button>
        }
      />
      {showForm && (
        <form
          className="panel feature-panel mb-5 grid gap-4 p-5 md:grid-cols-2"
          onSubmit={(event) => void handleCreate(event)}
        >
          <h2 className="text-base font-semibold md:col-span-2">
            Cadastrar tarefa
          </h2>
          <label className="text-sm md:col-span-2">
            Título
            <input
              className="field-input"
              name="title"
              required
              minLength={3}
              maxLength={160}
            />
          </label>
          <label className="text-sm">
            Vencimento
            <input className="field-input" name="due_date" type="date" />
          </label>
          <label className="text-sm">
            Prioridade
            <select
              className="field-input"
              name="priority"
              defaultValue="medium"
            >
              <option value="low">Baixa</option>
              <option value="medium">Média</option>
              <option value="high">Alta</option>
            </select>
          </label>
          <label className="text-sm">
            Cliente (opcional)
            <select className="field-input" name="client_id">
              <option value="">Nenhum</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>
                  {client.full_name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Caso (opcional)
            <select className="field-input" name="case_id">
              <option value="">Nenhum</option>
              {cases.map((item) => (
                <option key={item.id} value={item.id}>
                  NEK-{item.id.slice(0, 8).toUpperCase()} · {item.benefit_type}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-3 md:col-span-2">
            <button
              className="primary-button"
              type="submit"
              disabled={createMutation.isPending}
            >
              {createMutation.isPending ? "Salvando…" : "Salvar tarefa"}
            </button>
            <button
              className="text-button"
              type="button"
              onClick={() => setShowForm(false)}
            >
              Cancelar
            </button>
          </div>
          <ErrorMessage error={createMutation.error} />
        </form>
      )}
      <div
        className="task-filter-tabs"
        role="group"
        aria-label="Filtrar tarefas"
      >
        {(
          [
            { key: "all", label: "Todas" },
            { key: "open", label: "Pendentes" },
            { key: "completed", label: "Concluídas" },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            className={filter === item.key ? "tab-active" : ""}
            onClick={() => setFilter(item.key)}
          >
            {item.label} (
            {item.key === "all"
              ? tasks.length
              : item.key === "completed"
                ? tasks.filter((task) => task.status === "completed").length
                : tasks.filter(
                    (task) =>
                      task.status === "pending" ||
                      task.status === "in_progress",
                  ).length}
            )
          </button>
        ))}
      </div>
      <div className="panel feature-panel task-page-list">
        {tasksQuery.isPending ||
        clientsQuery.isPending ||
        casesQuery.isPending ? (
          <LoadingState noun="tarefas" />
        ) : tasksQuery.isError ? (
          <ErrorState
            message={tasksQuery.error.message}
            onRetry={() => void tasksQuery.refetch()}
          />
        ) : (
          rows.map((task) => {
            const completed = task.status === "completed";
            return (
              <div
                className={`task-page-row ${completed ? "task-done" : ""}`}
                key={task.id}
              >
                <button
                  className="task-check"
                  type="button"
                  aria-label={`${completed ? "Reabrir" : "Concluir"}: ${task.title}`}
                  aria-pressed={completed}
                  onClick={() =>
                    statusMutation.mutate({
                      id: task.id,
                      status: completed ? "pending" : "completed",
                    })
                  }
                />
                <div className="task-page-copy">
                  <strong>{task.title}</strong>
                  <span>
                    {task.client_id
                      ? (clients.find((client) => client.id === task.client_id)
                          ?.full_name ?? "Cliente")
                      : "Tarefa do escritório"}
                  </span>
                </div>
                <span className={`priority-label priority-${task.priority}`}>
                  {priorityLabels[task.priority]}
                </span>
                <span className="task-page-due">
                  <Icon name="clock" size={14} />
                  {task.due_date
                    ? formatDate(`${task.due_date}T12:00:00`)
                    : "Sem vencimento"}
                </span>
                <button
                  className="text-button text-red-700"
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Excluir a tarefa ${task.title}?`))
                      removeMutation.mutate(task.id);
                  }}
                >
                  Excluir
                </button>
              </div>
            );
          })
        )}
        {!tasksQuery.isPending && !tasksQuery.isError && rows.length === 0 && (
          <EmptyResults noun="tarefa" />
        )}
      </div>
      <ErrorMessage error={statusMutation.error ?? removeMutation.error} />
    </section>
  );
}

type BillingPlanCode = "monthly_launch" | "annual" | "founder_annual";
type BillingType = "UNDEFINED" | "PIX" | "BOLETO";

interface CheckoutResponse {
  success?: boolean;
  error?: string;
  status?: string;
  planCode?: string;
  billingType?: BillingType;
  introAmountMinor?: number;
  renewalAmountMinor?: number;
  currency?: string;
  paymentUrl?: string | null;
  message?: string;
}

function PracticeAreasSettingsPanel() {
  const { organization } = useOrganization();
  const { session } = useAuth();
  const queryClient = useQueryClient();
  const organizationId = organization?.id ?? "";
  const canManage =
    organization?.role === "owner" || organization?.role === "admin";
  const areasQuery = useQuery({
    queryKey: ["practice-area-settings", organizationId],
    queryFn: () => getOrganizationPracticeAreas(organizationId),
    enabled: Boolean(organizationId),
  });
  const areas = areasQuery.data ?? [];
  const enabledCount = areas.filter((area) => area.is_enabled).length;
  const areaMutation = useMutation({
    mutationFn: async (input: { code: string; enabled: boolean }) => {
      if (!canManage)
        throw new Error(
          "Somente proprietários e administradores podem gerenciar especialidades.",
        );
      if (!session?.user?.id)
        throw new Error("Sua sessão expirou. Entre novamente na NEKA.");
      if (input.enabled) {
        await enableOrganizationPracticeArea(
          organizationId,
          input.code,
          session.user.id,
        );
      } else {
        await disableOrganizationPracticeArea(organizationId, input.code);
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ["practice-area-settings", organizationId],
      });
      await queryClient.invalidateQueries({
        queryKey: ["cases", organizationId],
      });
    },
  });

  return (
    <section className="panel practice-areas-panel">
      <div className="practice-areas-heading">
        <div>
          <span className="eyebrow">NEKA · CONFIGURAÇÃO DO ESCRITÓRIO</span>
          <h2>Áreas jurídicas</h2>
          <p>
            Ative as especialidades em que o escritório trabalha. Elas estarão
            disponíveis no cadastro de casos para toda a equipe.
          </p>
        </div>
        <span className="settings-status">{enabledCount} ativa(s)</span>
      </div>

      {!canManage && (
        <p className="practice-areas-notice">
          Você pode consultar as especialidades do escritório. Somente o
          proprietário ou um administrador pode alterá-las.
        </p>
      )}

      {areasQuery.isPending ? (
        <p className="documents-help">
          Carregando catálogo de áreas jurídicas…
        </p>
      ) : areasQuery.isError ? (
        <p className="documents-alert" role="alert">
          {areasQuery.error.message}
        </p>
      ) : (
        <div className="practice-areas-list">
          {areas.map((area) => (
            <article className="practice-area-row" key={area.code}>
              <div className="practice-area-copy">
                <strong>{area.name}</strong>
                <p>{area.description}</p>
              </div>
              <span
                className={`practice-area-state ${area.is_enabled ? "is-enabled" : "is-disabled"}`}
              >
                {area.is_enabled ? "Ativa" : "Inativa"}
              </span>
              <button
                className={area.is_enabled ? "text-button" : "primary-button"}
                type="button"
                disabled={
                  !canManage ||
                  areaMutation.isPending ||
                  (area.is_enabled && enabledCount <= 1)
                }
                aria-label={`${area.is_enabled ? "Desativar" : "Ativar"} ${area.name}`}
                onClick={() =>
                  areaMutation.mutate({
                    code: area.code,
                    enabled: !area.is_enabled,
                  })
                }
                title={
                  area.is_enabled && enabledCount <= 1
                    ? "Mantenha ao menos uma especialidade ativa."
                    : undefined
                }
              >
                {area.is_enabled ? "Desativar" : "Ativar"}
              </button>
            </article>
          ))}
        </div>
      )}

      {areaMutation.error && (
        <p className="documents-alert" role="alert">
          {areaMutation.error.message}
        </p>
      )}
      <p className="practice-areas-footnote">
        Uma área que tenha casos vinculados não pode ser desativada. Os casos e
        seus históricos permanecem preservados.
      </p>
    </section>
  );
}
export function SettingsPage() {
  const { organization, profileName } = useOrganization();
  const { session } = useAuth();

  const [selectedPlan, setSelectedPlan] =
    useState<BillingPlanCode>("monthly_launch");
  const [billingType, setBillingType] = useState<BillingType>("UNDEFINED");
  const [customerDocument, setCustomerDocument] = useState("");

  const canManageBilling =
    organization?.role === "owner" || organization?.role === "admin";

  const checkoutMutation = useMutation<
    CheckoutResponse,
    Error,
    { planCode: BillingPlanCode; billingType: BillingType }
  >({
    mutationFn: async ({ planCode, billingType }) => {
      if (!supabase) {
        throw new Error("O serviço de autenticação não está configurado.");
      }

      if (!session?.access_token) {
        throw new Error("Sua sessão expirou. Entre novamente na NEKA.");
      }

      if (!organization?.id) {
        throw new Error("Nenhum escritório está selecionado.");
      }

      const { data, error } = await supabase.functions.invoke<CheckoutResponse>(
        "create-asaas-subscription",
        {
          body: {
            organizationId: organization.id,
            planCode,
            billingType,
            customerDocument,
          },
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        },
      );

      if (error) {
        let message = error.message;
        const context = "context" in error ? error.context : undefined;

        if (context instanceof Response) {
          const responseBody = (await context
            .clone()
            .json()
            .catch(() => null)) as { error?: unknown } | null;

          if (typeof responseBody?.error === "string") {
            message = responseBody.error;
          }
        }

        throw new Error(message);
      }

      if (!data?.success) {
        throw new Error(
          data?.error ?? "Não foi possível iniciar a contratação.",
        );
      }

      return data;
    },
  });

  const plans = [
    {
      code: "monthly_launch" as const,
      name: "Mensal",
      price: "R$ 59,90",
      detail: "Primeiro mês",
      renewal: "Depois, R$ 115,00 por mês",
      description: "Para começar com flexibilidade.",
    },
    {
      code: "annual" as const,
      name: "Anual",
      price: "R$ 997,00",
      detail: "Por ano",
      renewal: "Renovação anual pelo mesmo valor",
      description: "Um ano de acesso com pagamento anual.",
    },
    {
      code: "founder_annual" as const,
      name: "Fundador",
      price: "R$ 597,00",
      detail: "Primeiro ano",
      renewal: "Depois, R$ 997,00 por ano",
      description: "Oferta especial limitada aos 20 primeiros escritórios.",
    },
  ];

  const checkoutResult = checkoutMutation.data;

  return (
    <section className="feature-page">
      <PageHeading
        title="Configurações"
        description="Informações do espaço de trabalho e da conta conectada."
      />

      <div className="settings-grid">
        <article className="panel settings-card">
          <span className="settings-icon">
            <Icon name="overview" size={19} />
          </span>
          <div>
            <h2>Escritório</h2>
            <p>
              {organization?.name ?? "Escritório não identificado"} · ambiente
              conectado.
            </p>
            <span className="settings-status">Conectado</span>
          </div>
        </article>

        <article className="panel settings-card">
          <span className="settings-icon">
            <Icon name="leads" size={19} />
          </span>
          <div>
            <h2>Perfil e equipe</h2>
            <p>
              {profileName ?? "Seu perfil"} está conectado. Gerencie membros,
              convites e funções na seção Equipe e colaboradores abaixo.
            </p>
            <a className="settings-status" href="#equipe">
              Abrir gestão da equipe
            </a>
          </div>
        </article>

        <article className="panel settings-card">
          <span className="settings-icon">
            <Icon name="cases" size={19} />
          </span>
          <div>
            <h2>Dados e privacidade</h2>
            <p>
              Os documentos ficam em armazenamento privado. Consulte como a NEKA
              trata os dados do escritório.
            </p>
            <a className="settings-status" href="/privacidade.html">
              Consultar política
            </a>
          </div>
        </article>

        <article className="panel settings-card">
          <span className="settings-icon">
            <Icon name="settings" size={19} />
          </span>
          <div>
            <h2>Segurança da conta</h2>
            <p>
              Login por e-mail e Google, recuperação de senha e encerramento de
              sessão estão disponíveis.
            </p>
            <span className="settings-status">Autenticação ativa</span>
          </div>
        </article>
      </div>

      <PracticeAreasSettingsPanel />
      <TeamManagementPanel />
      <section className="panel billing-panel">
        <div className="billing-heading">
          <div>
            <span className="eyebrow">NEKA · ASSINATURA</span>
            <h2>Escolha seu plano</h2>
            <p>
              Selecione o plano e a forma de pagamento para contratar a NEKA.
            </p>
          </div>
        </div>

        {!canManageBilling && (
          <p className="billing-notice">
            Somente o proprietário ou um administrador do escritório pode
            contratar ou gerenciar uma assinatura.
          </p>
        )}

        <div className="billing-plans">
          {plans.map((plan) => (
            <button
              key={plan.code}
              type="button"
              className={`billing-plan-card ${
                selectedPlan === plan.code ? "is-selected" : ""
              }`}
              aria-pressed={selectedPlan === plan.code}
              onClick={() => {
                setSelectedPlan(plan.code);
                checkoutMutation.reset();
              }}
            >
              <span className="billing-plan-name">{plan.name}</span>
              <strong>{plan.price}</strong>
              <span className="billing-plan-detail">{plan.detail}</span>
              <span className="billing-plan-renewal">{plan.renewal}</span>
              <span className="billing-plan-description">
                {plan.description}
              </span>
              <span className="billing-plan-selection">
                {selectedPlan === plan.code
                  ? "Plano selecionado"
                  : "Selecionar plano"}
              </span>
            </button>
          ))}
        </div>

        <div className="billing-payment">
          <label
            className="billing-document-field"
            htmlFor="billing-customer-document"
          >
            <span>CPF ou CNPJ do titular da cobrança</span>
            <input
              id="billing-customer-document"
              type="text"
              inputMode="text"
              autoComplete="off"
              maxLength={18}
              value={customerDocument}
              onChange={(event) => {
                setCustomerDocument(event.target.value);
                checkoutMutation.reset();
              }}
              placeholder="Digite o CPF ou CNPJ"
            />
            <small>
              O documento será enviado ao Asaas para identificar o pagador e não
              será salvo nas tabelas da NEKA.
            </small>
          </label>
          <h3>Forma de pagamento</h3>
          <p className="billing-security-note">
            Você pode escolher uma forma agora ou deixar o Asaas apresentar as
            opções habilitadas na página de pagamento. Cartão de crédito só
            aparecerá se estiver habilitado na conta Asaas.
          </p>

          <div className="billing-payment-options">
            <button
              type="button"
              className={`billing-payment-option ${
                billingType === "UNDEFINED" ? "is-selected" : ""
              }`}
              aria-pressed={billingType === "UNDEFINED"}
              onClick={() => {
                setBillingType("UNDEFINED");
                checkoutMutation.reset();
              }}
            >
              Escolher na página do Asaas
            </button>
            <button
              type="button"
              className={`billing-payment-option ${
                billingType === "PIX" ? "is-selected" : ""
              }`}
              aria-pressed={billingType === "PIX"}
              onClick={() => {
                setBillingType("PIX");
                checkoutMutation.reset();
              }}
            >
              PIX
            </button>

            <button
              type="button"
              className={`billing-payment-option ${
                billingType === "BOLETO" ? "is-selected" : ""
              }`}
              aria-pressed={billingType === "BOLETO"}
              onClick={() => {
                setBillingType("BOLETO");
                checkoutMutation.reset();
              }}
            >
              Boleto bancário
            </button>
          </div>

          <button
            type="button"
            className="primary-button billing-submit"
            disabled={
              !canManageBilling ||
              !organization?.id ||
              !session ||
              !customerDocument.trim() ||
              checkoutMutation.isPending
            }
            onClick={() =>
              checkoutMutation.mutate({
                planCode: selectedPlan,
                billingType,
              })
            }
          >
            {checkoutMutation.isPending
              ? "Preparando cobrança..."
              : "Continuar para pagamento"}
          </button>

          <p className="billing-security-note">
            Pagamento processado pelo Asaas. A assinatura será ativada após a
            confirmação do pagamento.
          </p>
        </div>

        {checkoutMutation.isError && (
          <div className="billing-feedback billing-error" role="alert">
            <strong>Não foi possível iniciar a contratação.</strong>
            <p>{checkoutMutation.error.message}</p>
          </div>
        )}

        {checkoutResult && (
          <div className="billing-feedback billing-success" role="status">
            <strong>Solicitação de assinatura criada.</strong>
            <p>{checkoutResult.message}</p>

            {checkoutResult.paymentUrl ? (
              <a
                className="billing-payment-link"
                href={checkoutResult.paymentUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Abrir cobrança no Asaas
              </a>
            ) : (
              <p>
                A primeira cobrança ainda está sendo preparada. Aguarde a
                atualização e consulte novamente antes de iniciar outra
                contratação.
              </p>
            )}
          </div>
        )}
      </section>
    </section>
  );
}

export function HelpPage() {
  return (
    <section className="feature-page">
      <PageHeading
        title="Central de ajuda"
        description="Encontre orientações sobre sua conta e a rotina do escritório."
      />
      <div className="panel help-page-panel">
        <h2>Sobre a NEKA</h2>
        <p>
          Os registros de leads, clientes, casos e tarefas agora são armazenados
          no banco do escritório e protegidos por políticas de acesso. Os documentos
          ficam vinculados aos clientes. O advogado acompanha as intimações
          e confere os prazos.
        </p>
        <div className="help-faq">
          <details>
            <summary>Posso cadastrar CPF, NIT ou senha gov.br?</summary>
            <p>
              Não. Não cadastre CPF, NIT/PIS, senhas, dados bancários, laudos,
              exames ou informações médicas. O cadastro atual foi projetado para
              dados administrativos mínimos.
            </p>
          </details>
          <details>
            <summary>Os dados ficam separados por escritório?</summary>
            <p>
              As tabelas operacionais usam políticas RLS vinculadas à associação
              do usuário ao escritório. A operação comercial deve aguardar
              testes de isolamento com contas e organizações diferentes.
            </p>
          </details>
          <details>
            <summary>O login já está disponível?</summary>
            <p>
              Sim. O acesso por e-mail e senha e pela conta Google já está
              disponível. Também é possível solicitar a recuperação de senha
              pela tela de login.
            </p>
          </details>
          <details>
            <summary>A NEKA calcula prazos processuais?</summary>
            <p>
              Não. Datas de tarefas são lembretes administrativos e não
              substituem a leitura de intimações nem o cálculo e a conferência
              de prazos pelo advogado.
            </p>
          </details>
          <details>
            <summary>Posso anexar documentos de clientes?</summary>
            <p>
              Sim. Abra Documentos, selecione o cliente e envie o arquivo.
              A tela informa os formatos e o tamanho permitidos. Novos envios
              exigem assinatura vigente.
            </p>
          </details>
        </div>
        <h2>Falar com Henrique Santos</h2>
        <p>
          Para suporte, privacidade ou cancelamento, informe o nome do escritório.
          Evite enviar documentos de clientes ou senhas.
        </p>
        <a href="mailto:prismaa.agency@gmail.com">prismaa.agency@gmail.com</a>
        <Link className="text-button help-home-link" to="/">
          Voltar à visão geral <Icon name="arrow" size={15} />
        </Link>
      </div>
    </section>
  );
}

// Keep the type referenced here so the table's client link remains constrained
// to a client from the currently selected organization.
