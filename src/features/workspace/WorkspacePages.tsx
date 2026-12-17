import { ClientProfile, LinkedClient } from "./ClientProfile";
import { useSections } from "../../app/providers/useSections";
import { normalizeNpu } from "../djen/number";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "../../components/ui/Icon";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { benefitTypes } from "../../types/benefits";
import {
  convertLeadToClient,
  createCase,
  createLead,
  type ClientRecord,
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
import { SubscriptionPanel } from "./SubscriptionPanel";
import { MfaSettings } from "../auth/MfaSecurity";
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
                    <td data-label="Contato">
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
                    <td data-label="Origem">{lead.origin}</td>
                    <td data-label="Benefício">
                      {lead.benefit_interest || "Não informado"}
                    </td>
                    <td data-label="Status">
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
                    <td data-label="Ações">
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
  const [edit, setEdit] = useState<ClientRecord | "new" | null>(null);
  const [saved, savedId] = useState("");
  const { can, manager } = useSections();
  const next = (id: string) => (
    <>
      {can("casos") && <Link to={"/casos?cliente=" + id}>Novo caso</Link>}
      {can("documentos") && (
        <Link to={"/documentos?cliente=" + id}>Enviar documento</Link>
      )}
    </>
  );

  const clientsQuery = useQuery({
    queryKey: ["clients", organizationId],
    queryFn: () => getClients(organizationId),
    enabled: Boolean(organizationId),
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

  return (
    <section className="feature-page">
      <PageHeading
        title="Clientes"
        description="Cadastre a pessoa uma vez. Depois, abra um caso ou envie um documento pela mesma ficha."
        action={
          <button
            className="primary-button"
            type="button"
            onClick={() => setEdit(edit ? null : "new")}
          >
            <Icon name="plus" size={16} /> {edit ? "Fechar" : "Novo cliente"}
          </button>
        }
      />
      {edit ? (
        <ClientProfile
          key={edit === "new" ? "new" : edit.id}
          org={organizationId}
          client={edit === "new" ? undefined : edit}
          finish={(id) => {
            setEdit(null);
            savedId(id ?? "");
            if (id) setQueryText("");
          }}
        />
      ) : (
        saved &&
        clients.some((x) => x.id === saved) && (
          <div className="office-profile" role="status">
            <strong>Ficha salva. Qual é o próximo passo?</strong>
            <div className="office-actions">
              {next(saved)}
              <button className="text-button" onClick={() => savedId("")}>
                Fechar
              </button>
            </div>
          </div>
        )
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
                    <td data-label="Cliente">
                      <div className="lead-person">
                        <span className={`person-avatar avatar-${tone(index)}`}>
                          {initials(client.full_name)}
                        </span>
                        <strong>{client.full_name}</strong>
                      </div>
                    </td>
                    <td data-label="Telefone">{client.phone || "—"}</td>
                    <td data-label="E-mail">{client.email || "—"}</td>
                    <td data-label="Localidade">
                      {[client.city, client.state]
                        .filter(Boolean)
                        .join(" / ") || "—"}
                    </td>
                    <td data-label="Status">
                      <span className={"office-state " + client.status}>
                        {client.status === "active" ? "Ativo" : "Inativo"}
                      </span>
                    </td>
                    <td data-label="Ações">
                      <div className="office-actions">
                        <button
                          className="text-button"
                          type="button"
                          onClick={() => {
                            setEdit(client);
                            savedId("");
                          }}
                        >
                          Editar
                        </button>
                        {next(client.id)}
                      </div>
                      <details className="office-more">
                        <summary>Gerenciar cadastro</summary>
                        <button
                          type="button"
                          disabled={statusMutation.isPending}
                          onClick={() => {
                            if (
                              client.status === "active" &&
                              !window.confirm(
                                "Inativar " +
                                  client.full_name +
                                  "? A ficha será mantida e poderá ser reativada.",
                              )
                            )
                              return;
                            statusMutation.mutate({
                              id: client.id,
                              status:
                                client.status === "active"
                                  ? "inactive"
                                  : "active",
                            });
                          }}
                        >
                          {client.status === "active"
                            ? "Inativar cliente"
                            : "Reativar cliente"}
                        </button>
                        {manager && client.status === "inactive" && (
                          <button
                            className="text-red-700"
                            disabled={removeMutation.isPending}
                            type="button"
                            onClick={() => {
                              if (
                                window.confirm(
                                  "Excluir permanentemente a ficha de " +
                                    client.full_name +
                                    " e seus dados de identificação? Esta ação não pode ser desfeita.",
                                )
                              )
                                removeMutation.mutate(client.id);
                            }}
                          >
                            Excluir definitivamente
                          </button>
                        )}
                      </details>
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
  const [params] = useSearchParams();
  const { can } = useSections();
  const [selected, pick] = useState(params.get("cliente") ?? "");
  const [showForm, setShowForm] = useState(!!selected);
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
      {!clientsQuery.isPending && !clients.length && (
        <p className="office-profile">
          {can("clientes") ? (
            <Link to="/clientes">
              Cadastre um cliente antes de abrir o primeiro caso →
            </Link>
          ) : (
            "Peça acesso a Clientes para cadastrar casos."
          )}
        </p>
      )}
      {showForm && clients.length > 0 && (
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
              value={clientById.has(selected) ? selected : ""}
              onChange={(e) => pick(e.target.value)}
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
          <LinkedClient key={selected} client={clientById.get(selected)} />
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
              placeholder="Número CNJ, protocolo do INSS ou referência interna"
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
                    <td data-label="Referência">
                      <strong className="table-primary-text">
                        NEK-{item.id.slice(0, 8).toUpperCase()}
                      </strong>
                      {item.protocol_reference && (
                        <small className="block text-xs text-slate-500">
                          {item.protocol_reference}
                        </small>
                      )}
                    </td>
                    <td data-label="Cliente">
                      {clientById.get(item.client_id)?.full_name ??
                        "Cliente indisponível"}
                      <LinkedClient client={clientById.get(item.client_id)} />
                      <div className="office-actions">
                        {can("documentos") && can("clientes") && (
                          <Link
                            to={
                              "/documentos?cliente=" +
                              item.client_id +
                              "&caso=" +
                              item.id
                            }
                          >
                            Anexar documento
                          </Link>
                        )}
                        {can("intimacoes") &&
                          normalizeNpu(item.protocol_reference ?? "") && (
                            <Link to={"/intimacoes?caso=" + item.id}>
                              Consultar processo
                            </Link>
                          )}
                      </div>
                    </td>
                    <td data-label="Área / assunto">
                      <strong className="table-primary-text">
                        {practiceAreaByCode.get(item.practice_area_code)
                          ?.name ?? item.practice_area_code}
                      </strong>
                      <small className="block text-xs text-slate-500">
                        {item.benefit_type}
                      </small>
                    </td>
                    <td data-label="Etapa">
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
                    <td data-label="Atualizado">
                      {formatDate(item.updated_at)}
                    </td>
                    <td data-label="Ações">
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
  const [params] = useSearchParams();
  const billing = params.get("aba") === "assinatura";
  return (
    <section className="feature-page">
      <PageHeading
        title="Configurações"
        description={
          billing
            ? "Planos e pagamentos do escritório."
            : "Gerencie o escritório, a equipe e a segurança da sua conta."
        }
      />
      <nav className="settings-tabs" aria-label="Seções de configurações">
        <Link to="/configuracoes" aria-current={!billing ? "page" : undefined}>
          <Icon name="settings" size={16} /> Geral
        </Link>
        <Link
          to="/configuracoes?aba=assinatura"
          aria-current={billing ? "page" : undefined}
        >
          <Icon name="finance" size={16} /> Assinatura
        </Link>
      </nav>
      {billing ? (
        <SubscriptionPanel key={organization?.id} />
      ) : (
        <>
          <div className="settings-grid">
            <article className="panel settings-card">
              <span className="settings-icon">
                <Icon name="overview" size={19} />
              </span>
              <div>
                <h2>Escritório</h2>
                <p>
                  {organization?.name ?? "Escritório não identificado"} ·
                  ambiente conectado.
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
                  {profileName ?? "Seu perfil"} está conectado. Gerencie
                  membros, convites e funções na seção Equipe e colaboradores
                  abaixo.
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
                <p>Documentos privados ficam vinculados aos clientes.</p>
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
                  Proteja sua conta com um aplicativo autenticador. A
                  recuperação de senha e o encerramento de sessão permanecem
                  disponíveis.
                </p>
                <MfaSettings />
              </div>
            </article>
          </div>

          <PracticeAreasSettingsPanel />
          <TeamManagementPanel />
        </>
      )}
    </section>
  );
}

export function HelpPage() {
  return (
    <section className="feature-page">
      <PageHeading
        title="Central de ajuda"
        description="Entenda os limites da versão operacional atual da NEKA."
      />
      <div className="panel help-page-panel">
        <h2>Sobre a NEKA</h2>
        <p>Gerencie clientes, casos, tarefas e documentos do escritório.</p>
        <div className="help-faq">
          <details>
            <summary>Posso cadastrar CPF, NIT ou senha gov.br?</summary>
            <p>
              Não cadastre CPF em notas ou no assunto de um caso. Use os campos
              opcionais de CPF, RG e endereço na ficha de Clientes apenas quando
              necessários. A permissão de identificação é separada. Nunca
              informe senhas, NIT/PIS, dados bancários ou informações médicas
              nos campos de texto.
            </p>
          </details>
          <details>
            <summary>Os dados ficam separados por escritório?</summary>
            <p>
              Sim. Em Configurações, o proprietário pode selecionar Permissões
              por seção para cada colaborador ou advogado depois que o convite
              for aceito.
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
            <p>Abra Documentos, selecione o cliente e envie o arquivo.</p>
          </details>
        </div>
        <h2>Suporte, privacidade e cancelamento</h2>
        <a href="mailto:prismaa.agency@gmail.com">Falar com Henrique Santos</a>
        <Link className="text-button help-home-link" to="/">
          Voltar à visão geral <Icon name="arrow" size={15} />
        </Link>
      </div>
    </section>
  );
}

// Keep the type referenced here so the table's client link remains constrained
// to a client from the currently selected organization.
