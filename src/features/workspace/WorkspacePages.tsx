import { operationError } from "../../lib/operationError";
import { RemovalNotice } from "./RemovalNotice";
import {
  filterTasks,
  isTaskFilter,
  taskFilterLabels,
  validTaskDay,
  type TaskFilter,
} from "./taskFilters";
import { useTaskToday } from "./useTaskToday";
import { useDjenTaskLinks } from "../djen/useDjenTaskLinks";
import "./taskFilters.css";
import "./recordActions.css";
import { Conversions, type FunnelDay } from "./Conversions";
import { ClientProfile, LinkedClient } from "./ClientProfile";
import { useSections } from "../../app/providers/useSections";
import { normalizeNpu } from "../djen/number";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Icon } from "../../components/ui/Icon";
import { useOrganization } from "../../app/providers/OrganizationContext";
import {
  convertLeadToClient,
  createCase,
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
  updateTaskDueDate,
  type CaseStageDb,
  type LeadStatusDb,
  type TaskStatusDb,
} from "../../repositories/operationalRepository";
import { useAuth } from "../../app/providers/useAuth";
import { SubscriptionPanel } from "./SubscriptionPanel";
import { AccountSafety } from "../auth/AccountSafety";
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
      <span data-nia-recovery="load" />
    </div>
  );
}

function ErrorMessage({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <p className="mt-3 text-sm text-red-700" role="alert">
      {operationError(error)}
      <span data-nia-recovery="" />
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

function normalizeSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("pt-BR");
}

function recordMatcher(query: string) {
  const text = normalizeSearch(query.trim());
  const digits = /^[\d\s()+.-]+$/.test(text) ? text.replace(/\D/g, "") : "";
  return (fields: (string | null | undefined)[], phone?: string | null) =>
    !text ||
    fields.some((field) => field && normalizeSearch(field).includes(text)) ||
    Boolean(digits && phone?.replace(/\D/g, "").includes(digits));
}

function caseReference(id: string) {
  return `NEK-${id.slice(0, 8).toUpperCase()}`;
}

function clientActions(id: string, can: ReturnType<typeof useSections>["can"]) {
  const search = new URLSearchParams({ cliente: id }).toString();
  return (
    <>
      {can("casos") && (
        <Link to={`/casos?${search}`}>
          <Icon name="plus" size={16} /> Novo caso
        </Link>
      )}
      {can("documentos") && (
        <Link to={`/documentos?${search}`}>
          <Icon name="documents" size={16} /> Enviar documento
        </Link>
      )}
    </>
  );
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
  const { can, manager } = useSections();
  const canConvert = can("clientes");
  const [leadParams, clearLeadParams] = useSearchParams();
  const originClient = canConvert ? leadParams.get("origemCliente") : null;
  const conversionNotice = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const [queryText, setQueryText] = useState("");
  const [status, setStatus] = useState("Todos");
  const leadsQuery = useQuery({
    queryKey: ["leads", organizationId],
    queryFn: () => getLeads(organizationId),
    enabled: Boolean(organizationId),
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
        queryKey: ["clients", organizationId],
      });
      invalidateWorkspace(queryClient, organizationId);
      return queryClient.invalidateQueries({
        queryKey: ["leads", organizationId],
      });
    },
  });
  useEffect(() => {
    if (convertMutation.isSuccess) conversionNotice.current?.focus();
  }, [convertMutation.isSuccess]);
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
  const convertedLead = convertMutation.isSuccess
    ? leads.find((lead) => lead.id === convertMutation.variables)
    : undefined;
  const rows = useMemo(() => {
    const matches = recordMatcher(queryText);
    return leads.filter(
      (lead) =>
        (!originClient || lead.converted_client_id === originClient) &&
        (status === "Todos" || lead.status === status) &&
        matches(
          [
            lead.name,
            lead.origin,
            lead.benefit_interest,
            lead.email,
            lead.notes,
          ],
          lead.phone,
        ),
    );
  }, [leads, queryText, status, originClient]);

  return (
    <section className="feature-page">
      <PageHeading
        title="Leads"
        description="Organize novos contatos e acompanhe cada oportunidade de atendimento."
        action={
          <Link
            className="primary-button"
            to="/leads/novo"
            state={{ source: "leads" }}
          >
            <Icon name="plus" size={16} /> Novo lead
          </Link>
        }
      />
      {originClient && (
        <div className="task-selection record-actions record-context">
          <span>Lead de origem do cliente</span>
          <button
            className="text-button"
            type="button"
            onClick={() => {
              setStatus("Todos");
              setQueryText("");
              clearLeadParams({});
            }}
          >
            Ver todos os leads
          </button>
        </div>
      )}
      {canConvert && convertMutation.isSuccess && (
        <div
          className="office-profile"
          role="status"
          ref={conversionNotice}
          tabIndex={-1}
        >
          <strong>
            Lead convertido em cliente
            {convertedLead && ` · ${convertedLead.name}`}
          </strong>
          <div className="office-actions record-actions">
            <Link
              to={`/clientes?cliente=${encodeURIComponent(convertMutation.data)}`}
            >
              Ver cliente
            </Link>
            {clientActions(convertMutation.data, can)}
            <button
              type="button"
              className="text-button"
              onClick={() => convertMutation.reset()}
            >
              Fechar
            </button>
          </div>
        </div>
      )}
      <div className="panel feature-panel">
        <div className="feature-toolbar">
          <SearchField
            value={queryText}
            onChange={setQueryText}
            placeholder="Buscar por nome, telefone, e-mail, origem ou assunto..."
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
            message={operationError(
              leadsQuery.error,
              "Confira a conexão e tente carregar os contatos de novo.",
            )}
            onRetry={() => void leadsQuery.refetch()}
          />
        ) : (
          <div className="table-wrap">
            <table className="feature-table">
              <thead>
                <tr>
                  <th>CONTATO</th>
                  <th>ORIGEM</th>
                  <th>ASSUNTO</th>
                  <th>STATUS</th>
                  {(canConvert || manager) && <th>AÇÕES</th>}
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
                        <div className="max-w-xs whitespace-normal [overflow-wrap:anywhere]">
                          <strong>{lead.name}</strong>
                          {lead.phone && (
                            <small className="block text-xs text-slate-600">
                              {lead.phone}
                            </small>
                          )}
                          {lead.email && (
                            <small className="block text-xs text-slate-600">
                              {lead.email}
                            </small>
                          )}
                          {!lead.phone && !lead.email && (
                            <small className="block text-xs text-slate-600">
                              Sem contato informado
                            </small>
                          )}
                          {lead.notes?.trim() && (
                            <details className="office-linked">
                              <summary>Observações administrativas</summary>
                              <p className="whitespace-pre-wrap">
                                {lead.notes}
                              </p>
                            </details>
                          )}
                        </div>
                      </div>
                    </td>
                    <td data-label="Origem">{lead.origin}</td>
                    <td data-label="Assunto">
                      {lead.benefit_interest || "Não informado"}
                    </td>
                    <td data-label="Status">
                      {lead.status === "converted" ? (
                        <span className="office-state active">
                          {leadStatusLabels.converted}
                        </span>
                      ) : (
                        <select
                          className="status-select"
                          aria-label={`Status de ${lead.name}`}
                          value={lead.status}
                          disabled={
                            statusMutation.isPending ||
                            (convertMutation.isPending &&
                              convertMutation.variables === lead.id)
                          }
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
                      )}
                    </td>
                    {(canConvert || manager) && (
                      <td data-label="Ações">
                        <div className="office-actions record-actions">
                          {canConvert &&
                            lead.status === "converted" &&
                            lead.converted_client_id && (
                              <Link
                                to={`/clientes?cliente=${encodeURIComponent(lead.converted_client_id)}`}
                              >
                                Ver cliente
                              </Link>
                            )}
                          {canConvert &&
                            lead.status !== "converted" &&
                            lead.status !== "lost" && (
                              <button
                                className="text-button"
                                type="button"
                                disabled={
                                  convertMutation.isPending ||
                                  statusMutation.isPending ||
                                  removeMutation.isPending
                                }
                                onClick={() => convertMutation.mutate(lead.id)}
                              >
                                {convertMutation.isPending &&
                                convertMutation.variables === lead.id
                                  ? "Convertendo…"
                                  : "Converter"}
                              </button>
                            )}
                          {manager && (
                            <button
                              className="record-danger"
                              type="button"
                              disabled={
                                removeMutation.isPending ||
                                (convertMutation.isPending &&
                                  convertMutation.variables === lead.id)
                              }
                              onClick={() => {
                                if (
                                  window.confirm(`Excluir o lead ${lead.name}?`)
                                )
                                  removeMutation.mutate(lead.id);
                              }}
                            >
                              <Icon name="trash" size={16} /> Excluir
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 &&
              (leads.length ? (
                <div className="empty-state">
                  <strong>Nenhum lead com estes filtros</strong>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => {
                      setQueryText("");
                      setStatus("Todos");
                    }}
                  >
                    Limpar filtros
                  </button>
                </div>
              ) : (
                <EmptyResults noun="lead" />
              ))}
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
  const [params, setParams] = useSearchParams();
  const selectedId = params.get("cliente");
  const [edit, setEdit] = useState<ClientRecord | "new" | null>(null);
  const [saved, savedId] = useState("");
  const { can, manager } = useSections();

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
  const rows = useMemo(() => {
    if (selectedId) return clients.filter((client) => client.id === selectedId);
    const matches = recordMatcher(queryText);
    return clients.filter((client) =>
      matches(
        [client.full_name, client.email, client.city, client.state],
        client.phone,
      ),
    );
  }, [clients, queryText, selectedId]);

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
            if (id) {
              setQueryText("");
              if (selectedId && selectedId !== id)
                setParams({}, { replace: true });
            }
          }}
        />
      ) : (
        saved &&
        clients.some((x) => x.id === saved) && (
          <div className="office-profile" role="status">
            <strong>Ficha salva. Qual é o próximo passo?</strong>
            <div className="office-actions record-actions">
              {clientActions(saved, can)}
              <button className="text-button" onClick={() => savedId("")}>
                Fechar
              </button>
            </div>
          </div>
        )
      )}
      <div className="panel feature-panel">
        <div className="feature-toolbar">
          {selectedId ? (
            <div className="office-actions record-actions">
              <strong>Cliente selecionado</strong>
              <Link to="/clientes" replace>
                Ver todos os clientes
              </Link>
            </div>
          ) : (
            <SearchField
              value={queryText}
              onChange={setQueryText}
              placeholder="Buscar por nome, telefone, e-mail ou localidade..."
            />
          )}
          <span className="result-count">
            {rows.length} {rows.length === 1 ? "cliente" : "clientes"}
          </span>
        </div>
        {clientsQuery.isPending ? (
          <LoadingState noun="clientes" />
        ) : clientsQuery.isError ? (
          <ErrorState
            message={operationError(
              clientsQuery.error,
              "Confira a conexão e tente carregar os clientes de novo.",
            )}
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
                      <div className="office-actions record-actions">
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
                        {clientActions(client.id, can)}
                      </div>
                      <details className="record-manage">
                        <summary>
                          <Icon name="chevron" size={16} /> Gerenciar cadastro
                        </summary>
                        <div className="record-actions">
                          <button
                            type="button"
                            disabled={
                              statusMutation.isPending ||
                              removeMutation.isPending
                            }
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
                              removeMutation.reset();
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
                              className="record-danger"
                              disabled={
                                removeMutation.isPending ||
                                statusMutation.isPending
                              }
                              type="button"
                              onClick={() => {
                                if (
                                  window.confirm(
                                    "Excluir permanentemente a ficha de " +
                                      client.full_name +
                                      " e seus dados de identificação? Esta ação não pode ser desfeita.",
                                  )
                                ) {
                                  statusMutation.reset();
                                  removeMutation.mutate(client.id);
                                }
                              }}
                            >
                              <Icon name="trash" size={16} /> Excluir
                              definitivamente
                            </button>
                          )}
                        </div>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 &&
              (selectedId ? (
                <p role="status" className="empty-state">
                  Cliente indisponível neste escritório.
                </p>
              ) : (
                <EmptyResults noun="cliente" />
              ))}
          </div>
        )}
        {removeMutation.error && removeMutation.variables ? (
          <RemovalNotice
            client
            id={removeMutation.variables}
            error={removeMutation.error}
            close={removeMutation.reset}
          />
        ) : (
          <ErrorMessage error={statusMutation.error} />
        )}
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
  const [params, setParams] = useSearchParams();
  const { can, manager } = useSections();
  const canViewClients = can("clientes");
  const linkedClient = canViewClients ? params.get("vinculo") : null;
  const [selected, pick] = useState(
    canViewClients ? (params.get("cliente") ?? "") : "",
  );
  const [showForm, setShowForm] = useState(!!selected);
  const casesQuery = useQuery({
    queryKey: ["cases", organizationId],
    queryFn: () => getCases(organizationId),
    enabled: Boolean(organizationId),
  });
  const clientsQuery = useQuery({
    queryKey: ["clients", organizationId],
    queryFn: () => getClients(organizationId),
    enabled: Boolean(organizationId) && canViewClients,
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
  const clients = useMemo(
    () => (canViewClients ? (clientsQuery.data ?? []) : []),
    [canViewClients, clientsQuery.data],
  );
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
  const rows = useMemo(() => {
    const matches = recordMatcher(queryText);
    return cases.filter((item) => {
      if (linkedClient && item.client_id !== linkedClient) return false;
      if (stageFilter !== "Todos" && item.stage !== stageFilter) return false;
      const client = clientById.get(item.client_id);
      return matches(
        [
          item.id,
          caseReference(item.id),
          item.benefit_type,
          practiceAreaByCode.get(item.practice_area_code)?.name ??
            item.practice_area_code,
          item.protocol_reference,
          client?.full_name,
          client?.email,
        ],
        client?.phone,
      );
    });
  }, [
    cases,
    clientById,
    practiceAreaByCode,
    queryText,
    stageFilter,
    linkedClient,
  ]);
  function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    createMutation.mutate({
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
          canViewClients && (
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
          )
        }
      />
      {(!canViewClients || (clientsQuery.isSuccess && !clients.length)) && (
        <p className="office-profile">
          {canViewClients ? (
            <Link to="/clientes">
              Cadastre um cliente antes de abrir o primeiro caso →
            </Link>
          ) : (
            "Peça acesso a Clientes para cadastrar casos."
          )}
        </p>
      )}
      {canViewClients && clientsQuery.isError && (
        <ErrorState
          message="Não foi possível atualizar a lista de clientes."
          onRetry={() => void clientsQuery.refetch()}
        />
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
        {linkedClient && (
          <div className="task-selection record-actions record-context">
            <span>
              Casos vinculados ·{" "}
              {clientById.get(linkedClient)?.full_name ?? "Cliente selecionado"}
            </span>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setQueryText("");
                setStageFilter("Todos");
                setParams({});
              }}
            >
              Ver todos os casos
            </button>
            <Link
              className="record-back"
              to={"/clientes?cliente=" + encodeURIComponent(linkedClient)}
            >
              <Icon name="arrow" size={16} /> Voltar ao cliente
            </Link>
          </div>
        )}
        <div className="feature-toolbar">
          <SearchField
            value={queryText}
            onChange={setQueryText}
            placeholder={
              canViewClients
                ? "Buscar por referência, cliente, telefone ou assunto..."
                : "Buscar por referência, área ou assunto..."
            }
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
          <span className="result-count">
            {rows.length} {rows.length === 1 ? "caso" : "casos"}
          </span>
        </div>
        {casesQuery.isPending ||
        (canViewClients && clientsQuery.isPending) ||
        practiceAreasQuery.isPending ? (
          <LoadingState noun="casos" />
        ) : casesQuery.isError || practiceAreasQuery.isError ? (
          <ErrorState
            message={operationError(
              casesQuery.error ?? practiceAreasQuery.error,
              "Confira a conexão e atualize a lista de casos.",
            )}
            onRetry={() => {
              if (casesQuery.isError) void casesQuery.refetch();
              if (practiceAreasQuery.isError) void practiceAreasQuery.refetch();
            }}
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
                  {manager && <th>AÇÕES</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => (
                  <tr key={item.id}>
                    <td data-label="Referência">
                      <strong className="table-primary-text">
                        {caseReference(item.id)}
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
                      <div className="office-actions record-actions case-attachments">
                        {can("documentos") && canViewClients && (
                          <Link
                            to={
                              "/documentos?cliente=" +
                              item.client_id +
                              "&caso=" +
                              item.id
                            }
                          >
                            <Icon name="documents" size={16} /> Anexar documento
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
                        disabled={
                          stageMutation.isPending || removeMutation.isPending
                        }
                        onChange={(event) => {
                          removeMutation.reset();
                          stageMutation.mutate({
                            id: item.id,
                            stage: event.target.value as CaseStageDb,
                          });
                        }}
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
                    {manager && (
                      <td data-label="Ações">
                        <button
                          className="record-danger"
                          type="button"
                          disabled={
                            removeMutation.isPending || stageMutation.isPending
                          }
                          onClick={() => {
                            if (
                              window.confirm(
                                "Excluir este caso definitivamente? Isso também pode apagar movimentações, alertas e a memória da NIA vinculados ao caso. Para manter o histórico, cancele e escolha a etapa Arquivado.",
                              )
                            ) {
                              stageMutation.reset();
                              removeMutation.mutate(item.id);
                            }
                          }}
                        >
                          <Icon name="trash" size={16} /> Excluir
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <EmptyResults noun="caso" />}
          </div>
        )}
        {removeMutation.error && removeMutation.variables ? (
          <RemovalNotice
            client={false}
            id={removeMutation.variables}
            ownerId={
              cases.find((c) => c.id === removeMutation.variables)?.client_id
            }
            error={removeMutation.error}
            close={removeMutation.reset}
          />
        ) : (
          <ErrorMessage error={stageMutation.error} />
        )}
      </div>
    </section>
  );
}

export function TasksPage() {
  const { organization } = useOrganization();
  const { user } = useAuth();
  const today = useTaskToday();
  const origins = useDjenTaskLinks();
  const [params, setParams] = useSearchParams();
  const requestedFilter = params.get("filtro");
  const filter = isTaskFilter(requestedFilter) ? requestedFilter : "todas";
  const requestedDay = params.get("dia");
  const selectedDay = validTaskDay(requestedDay) ? requestedDay : null;
  const taskId = params.get("tarefa");
  const viaCase = params.get("doCaso"),
    viaClient = params.get("doCliente");
  const selection =
    taskId !== null || selectedDay !== null || !!viaCase || !!viaClient;
  const [editing, setEditing] = useState<{
    id: string;
    originalDay: string | null;
    date: string;
  } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const submitting = useRef(false);
  function selectFilter(next: TaskFilter) {
    setParams(next === "todas" ? {} : { filtro: next }, {
      preventScrollReset: true,
    });
  }
  const organizationId = organization?.id ?? "";
  const queryClient = useQueryClient();
  const { can, manager } = useSections();
  const [clientId, chooseClient] = useState("");
  const [caseId, chooseCase] = useState("");
  function resetForm() {
    chooseClient("");
    chooseCase("");
    setShowForm(false);
  }
  const [showForm, setShowForm] = useState(false);
  const canOpenCalendar = ["clientes", "casos", "tarefas", "leads"].every(can);
  function refreshTasks() {
    void queryClient.invalidateQueries({ queryKey: ["tasks", organizationId] });
    invalidateWorkspace(queryClient, organizationId);
  }
  const tasksQuery = useQuery({
    queryKey: ["tasks", organizationId],
    queryFn: () => getTasks(organizationId),
    enabled: Boolean(organizationId),
  });
  const clientsQuery = useQuery({
    queryKey: ["clients", organizationId],
    queryFn: () => getClients(organizationId),
    enabled: Boolean(organizationId) && can("clientes"),
  });
  const casesQuery = useQuery({
    queryKey: ["cases", organizationId],
    queryFn: () => getCases(organizationId),
    enabled: Boolean(organizationId) && can("casos"),
  });
  const createMutation = useMutation({
    mutationFn: (input: {
      title: string;
      due_date: string;
      priority: "low" | "medium" | "high";
      client_id: string;
      case_id: string;
    }) => createTask(organizationId, input),
    onSuccess: refreshTasks,
    onSettled: () => {
      submitting.current = false;
    },
  });
  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TaskStatusDb }) =>
      updateTaskStatus(organizationId, id, status),
    onSuccess: refreshTasks,
  });
  const removeMutation = useMutation({
    mutationFn: (id: string) => deleteTask(organizationId, id),
    onSuccess: (_, id) => {
      refreshTasks();
      void queryClient.invalidateQueries({
        queryKey: ["djen", organizationId],
      });
      void queryClient.invalidateQueries({
        queryKey: ["djen-task-links", organizationId],
      });
      if (id === saved) setSaved(null);
    },
  });
  const dateMutation = useMutation({
    mutationFn: ({ id, originalDay, date }: NonNullable<typeof editing>) =>
      updateTaskDueDate(organizationId, id, originalDay, date || null),
    onSuccess: () => {
      refreshTasks();
      setEditing(null);
    },
  });
  const busy =
    statusMutation.isPending ||
    removeMutation.isPending ||
    dateMutation.isPending;
  const tasks = tasksQuery.isSuccess ? tasksQuery.data : [];
  const clients =
    can("clientes") && clientsQuery.isSuccess ? clientsQuery.data : [];
  const cases = can("casos") && casesQuery.isSuccess ? casesQuery.data : [];
  const clientNames = new Map(
    clients.map((client) => [client.id, client.full_name]),
  );
  const casesById = new Map(cases.map((item) => [item.id, item]));
  const options = clientId
    ? cases.filter((item) => item.client_id === clientId)
    : cases;
  const invalidLink =
    (clientId && !clientNames.has(clientId)) ||
    (caseId && !options.some((item) => item.id === caseId));
  const rows = viaCase
    ? tasks.filter((t) => t.case_id === viaCase)
    : viaClient
      ? tasks.filter((t) => t.client_id === viaClient)
      : taskId !== null
        ? tasks.filter((task) => task.id === taskId)
        : selectedDay
          ? tasks.filter(
              (task) =>
                task.due_date === selectedDay && task.status !== "canceled",
            )
          : filterTasks(tasks, filter, today);
  const tabs = ["todas", "pendentes", "concluidas"] as const;
  const periodFilters = (Object.keys(taskFilterLabels) as TaskFilter[]).filter(
    (key) => !tabs.some((tab) => tab === key),
  );
  function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (invalidLink || createMutation.isPending || submitting.current) return;
    submitting.current = true;
    createMutation.mutate(
      {
        title: String(form.get("title") ?? ""),
        due_date: String(form.get("due_date") ?? ""),
        priority: String(form.get("priority") ?? "medium") as
          "low" | "medium" | "high",
        client_id: clientId,
        case_id: caseId,
      },
      {
        // O retorno de uma tela desmontada não pode ativar a NIA em outra sessão.
        onSuccess(data) {
          if (data.organization_id !== organizationId || !user) return;
          resetForm();
          setSaved(data.id);
          window.dispatchEvent(
            new CustomEvent("neka:task-created", {
              detail: {
                organizationId,
                userId: user.id,
                dated: Boolean(data.due_date),
              },
            }),
          );
        },
      },
    );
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
            disabled={createMutation.isPending}
            data-nia={showForm ? undefined : "new-task"}
            aria-expanded={showForm}
            onClick={() => {
              createMutation.reset();
              setSaved(null);
              if (showForm) resetForm();
              else setShowForm(true);
            }}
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
              data-nia="task-title"
              disabled={createMutation.isPending}
              required
              minLength={3}
              maxLength={160}
            />
          </label>
          <label className="text-sm">
            Vencimento
            <input
              className="field-input"
              name="due_date"
              type="date"
              disabled={createMutation.isPending}
              defaultValue={selectedDay ?? ""}
            />
          </label>
          <label className="text-sm">
            Prioridade
            <select
              className="field-input"
              name="priority"
              disabled={createMutation.isPending}
              defaultValue="medium"
            >
              <option value="low">Baixa</option>
              <option value="medium">Média</option>
              <option value="high">Alta</option>
            </select>
          </label>
          {can("clientes") && (
            <label className="text-sm">
              Cliente (opcional)
              <select
                className="field-input"
                name="client_id"
                disabled={createMutation.isPending}
                value={clientId}
                onChange={(e) => {
                  chooseClient(e.target.value);
                  chooseCase("");
                }}
              >
                <option value="">Nenhum</option>
                {clients.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.full_name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {can("casos") && (
            <label className="text-sm">
              Caso (opcional)
              <select
                className="field-input"
                name="case_id"
                disabled={createMutation.isPending}
                value={caseId}
                onChange={(e) => {
                  const selected = casesById.get(e.target.value);
                  chooseCase(e.target.value);
                  if (selected && clientNames.has(selected.client_id))
                    chooseClient(selected.client_id);
                }}
              >
                <option value="">Nenhum</option>
                {options.map((item) => (
                  <option key={item.id} value={item.id}>
                    {caseReference(item.id)} · {item.benefit_type}
                  </option>
                ))}
              </select>
            </label>
          )}
          {invalidLink && (
            <p role="alert">
              O vínculo mudou. Selecione o cliente e o caso novamente.
              <span data-nia-recovery="" />
            </p>
          )}
          <div className="flex gap-3 md:col-span-2">
            <button
              className="primary-button"
              type="submit"
              data-nia="save-task"
              disabled={createMutation.isPending || Boolean(invalidLink)}
            >
              {createMutation.isPending ? "Salvando…" : "Salvar tarefa"}
            </button>
            <button
              className="text-button"
              type="button"
              disabled={createMutation.isPending}
              onClick={resetForm}
            >
              Cancelar
            </button>
          </div>
          <ErrorMessage error={createMutation.error} />
        </form>
      )}
      {saved &&
        tasksQuery.isSuccess &&
        !tasksQuery.isFetching &&
        tasks.some((task) => task.id === saved) &&
        !rows.some((task) => task.id === saved) && (
          <p className="task-selection" role="status">
            A tarefa foi salva fora deste filtro.{" "}
            <Link
              className="text-button"
              to={"/tarefas?tarefa=" + encodeURIComponent(saved)}
            >
              Abrir tarefa salva
            </Link>
          </p>
        )}
      <div
        className="task-filter-tabs task-filters"
        role="group"
        aria-label="Filtrar tarefas"
      >
        {tabs.map((key) => {
          const active = !selection && filter === key;
          return (
            <button
              type="button"
              key={key}
              className={active ? "tab-active" : ""}
              aria-pressed={active}
              onClick={() => selectFilter(key)}
            >
              {taskFilterLabels[key]}
              {tasksQuery.isSuccess &&
                " (" + filterTasks(tasks, key, today).length + ")"}
            </button>
          );
        })}
        <label>
          <span className="sr-only">Filtrar por vencimento</span>
          <select
            className="field-input"
            value={!selection && periodFilters.includes(filter) ? filter : ""}
            onChange={(e) =>
              selectFilter(
                isTaskFilter(e.target.value) ? e.target.value : "todas",
              )
            }
          >
            <option value="">Por vencimento</option>
            {periodFilters.map((key) => (
              <option key={key} value={key}>
                {taskFilterLabels[key]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {selection || periodFilters.includes(filter) ? (
        <div className="task-selection record-actions record-context">
          <span>
            {viaCase
              ? "Tarefas vinculadas ao caso"
              : viaClient
                ? "Tarefas vinculadas ao cliente"
                : taskId !== null
                  ? "Tarefa selecionada"
                  : selectedDay
                    ? "Agenda de " + formatDate(selectedDay + "T12:00:00")
                    : taskFilterLabels[filter]}
            {tasksQuery.isSuccess && " (" + rows.length + ")"}
          </span>
          <button
            className="text-button"
            type="button"
            onClick={() => selectFilter("todas")}
          >
            Limpar filtro
          </button>
        </div>
      ) : null}
      {origins.failed && (
        <div className="task-selection" role="alert">
          Não foi possível consultar as intimações de origem.{" "}
          <button
            type="button"
            className="text-button"
            onClick={() => void origins.retry()}
          >
            Tentar novamente
          </button>
          <span data-nia-recovery="" />
        </div>
      )}
      <div className="panel feature-panel task-page-list">
        {tasksQuery.isPending ||
        (can("clientes") && clientsQuery.isPending) ||
        (can("casos") && casesQuery.isPending) ? (
          <LoadingState noun="tarefas" />
        ) : tasksQuery.isError ? (
          <ErrorState
            message="Não foi possível consultar as tarefas do escritório."
            onRetry={() => void tasksQuery.refetch()}
          />
        ) : (
          rows.map((task) => {
            const completed = task.status === "completed";
            const canceled = task.status === "canceled";
            const origin = origins.links?.byTask.get(task.id);
            const linked = task.case_id
              ? casesById.get(task.case_id)
              : undefined;
            const clientName = clientNames.get(
              linked?.client_id ?? task.client_id ?? "",
            );
            return (
              <div
                className={`task-page-row ${completed ? "task-done" : ""}`}
                key={task.id}
              >
                {canceled ? (
                  <span>Cancelada</span>
                ) : (
                  <button
                    className="task-check"
                    disabled={busy || editing?.id === task.id}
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
                )}
                <div className="task-page-copy">
                  <strong>{task.title}</strong>
                  <span>
                    {[clientName, linked && caseReference(linked.id)]
                      .filter(Boolean)
                      .join(" · ") ||
                      (task.client_id || task.case_id
                        ? "Vínculo indisponível"
                        : "Tarefa do escritório")}
                  </span>
                  <div className="task-detail-links">
                    {origin && can("intimacoes") && (
                      <span>
                        <Link
                          className="text-button"
                          to={
                            "/intimacoes?publicacao=" +
                            encodeURIComponent(origin.source_id)
                          }
                        >
                          Ver intimação de origem
                        </Link>
                        {origin.responsible_id === user?.id &&
                          " · Você é responsável"}
                      </span>
                    )}
                    {canOpenCalendar && !canceled && task.due_date && (
                      <Link
                        to={"/?dia=" + task.due_date}
                        className="text-button"
                      >
                        Ver na agenda
                      </Link>
                    )}
                  </div>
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
                {!completed &&
                  !canceled &&
                  (editing?.id === task.id ? (
                    <form
                      className="task-change-date"
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (
                          !busy &&
                          editing &&
                          (editing.date || null) !== editing.originalDay &&
                          (!editing.date || validTaskDay(editing.date))
                        )
                          dateMutation.mutate(editing);
                      }}
                    >
                      <label>
                        Novo vencimento
                        <input
                          className="field-input"
                          type="date"
                          value={editing.date}
                          disabled={busy}
                          onChange={(e) =>
                            setEditing({ ...editing, date: e.target.value })
                          }
                        />
                      </label>
                      <button
                        type="submit"
                        className="text-button"
                        disabled={
                          busy || (editing.date || null) === editing.originalDay
                        }
                      >
                        {editing.date ? "Salvar data" : "Remover data"}
                      </button>
                      <button
                        type="button"
                        className="text-button"
                        disabled={busy}
                        onClick={() => {
                          dateMutation.reset();
                          setEditing(null);
                        }}
                      >
                        Cancelar alteração
                      </button>
                      {dateMutation.isError && (
                        <span role="alert">
                          Não foi possível confirmar a data. Atualize a lista
                          para conferir.
                          <span data-nia-recovery="" />
                        </span>
                      )}
                    </form>
                  ) : (
                    <button
                      className="text-button"
                      type="button"
                      disabled={busy || !!editing}
                      aria-label={"Alterar vencimento de " + task.title}
                      onClick={() =>
                        setEditing({
                          id: task.id,
                          originalDay: task.due_date,
                          date: task.due_date ?? "",
                        })
                      }
                    >
                      Alterar data
                    </button>
                  ))}
                {manager && (
                  <button
                    disabled={busy || editing?.id === task.id}
                    className="text-button text-red-700"
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Excluir a tarefa ${task.title}?`))
                        removeMutation.mutate(task.id);
                    }}
                  >
                    Excluir
                  </button>
                )}
              </div>
            );
          })
        )}
        {!tasksQuery.isPending && !tasksQuery.isError && rows.length === 0 && (
          <p className="empty-state">
            {taskId !== null
              ? "Tarefa indisponível neste escritório."
              : "Nenhuma tarefa nesta seleção."}
          </p>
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
          {operationError(
            areasQuery.error,
            "Não foi possível consultar as especialidades. Atualize a página.",
          )}
          <span data-nia-recovery="" />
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
          {operationError(areaMutation.error)}
          <span data-nia-recovery="" />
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
  const security = params.get("aba") === "seguranca";
  const billing = params.get("aba") === "assinatura";
  const conversions = params.get("aba") === "conversoes";
  const { authClient, user } = useAuth();
  const report = useQuery({
    queryKey: ["site-funnel", user?.id, organization?.id],
    enabled: Boolean(authClient && user && organization?.role === "owner"),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: "always",
    queryFn: async () => {
      const { data, error } = await authClient!.rpc("site_funnel", {
        p_org: organization!.id,
      });
      if (error) throw error;
      return Array.isArray(data) ? (data as FunnelDay[]) : null;
    },
  });
  const visible =
    organization?.role === "owner" && !report.isError && report.data;
  const slots = useQuery({
    queryKey: ["founder-availability", organization?.id, user?.id],
    enabled: Boolean(visible && conversions && authClient && organization),
    retry: false,
    queryFn: async () => {
      const { data, error } = await authClient!.rpc(
        "neka_founder_availability",
        { p_organization_id: organization!.id },
      );
      return !error && Number.isInteger(data) && data >= 0 && data <= 20
        ? Number(data)
        : null;
    },
  });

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
        <Link
          to="/configuracoes"
          aria-current={
            !security && !billing && !conversions ? "page" : undefined
          }
        >
          <Icon name="settings" size={16} /> Geral
        </Link>
        <Link
          to="/configuracoes?aba=assinatura"
          aria-current={billing ? "page" : undefined}
        >
          <Icon name="finance" size={16} /> Assinatura
        </Link>
        <Link
          to="/configuracoes?aba=seguranca"
          aria-current={security ? "page" : undefined}
        >
          Segurança
        </Link>
        {visible && (
          <Link
            className="acq-tab"
            to="/configuracoes?aba=conversoes"
            aria-current={conversions ? "page" : undefined}
          >
            Conversões
          </Link>
        )}
      </nav>
      {security ? (
        <AccountSafety key={organization?.id} org={organization?.id ?? ""} />
      ) : conversions ? (
        visible ? (
          <Conversions
            scope={JSON.stringify([user?.id, organization?.id])}
            data={visible}
            slots={slots.data}
            refresh={() => {
              void report.refetch();
              void slots.refetch();
            }}
            busy={report.isFetching}
          />
        ) : (
          <p role="status">
            {report.isFetching
              ? "Consultando o painel…"
              : "Painel indisponível para esta conta."}
          </p>
        )
      ) : billing ? (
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
                <MfaSettings />
                <Link
                  className="settings-status"
                  to="/configuracoes?aba=seguranca"
                >
                  Revisar acessos e sessões
                </Link>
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
        description="Encontre o próximo passo para trabalhar com a NEKA."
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
            <summary>Como entro ou recupero minha senha?</summary>
            <p>
              Entre com seu e-mail e senha ou use sua conta Google. Também é
              possível solicitar a recuperação de senha pela tela de login.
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
            <summary>Como comparo duas versões em PDF?</summary>
            <p>
              Em Documentos, abra a NIA e selecione as minutas. Confira cada
              alteração nas páginas indicadas antes de criar uma tarefa. Se a
              leitura estiver incompleta, consulte o original.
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
