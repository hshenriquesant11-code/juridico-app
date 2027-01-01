import { supabase } from "../lib/supabase/client";
import type { DashboardData } from "../types/dashboard";
import { shiftTaskDay, taskToday } from "../features/workspace/taskFilters";

export type LeadStatusDb =
  "new" | "contacted" | "qualified" | "converted" | "lost";
export type ClientStatusDb = "active" | "inactive";
export type CaseStageDb =
  | "triage"
  | "documents"
  | "administrative"
  | "judicial"
  | "concluded"
  | "archived";
export type CaseStatusDb = "active" | "closed" | "archived";
export type TaskPriorityDb = "low" | "medium" | "high";
export type TaskStatusDb = "pending" | "in_progress" | "completed" | "canceled";

export interface LeadRecord {
  id: string;
  organization_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  benefit_interest: string | null;
  origin: string;
  notes: string;
  status: LeadStatusDb;
  converted_client_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClientRecord {
  id: string;
  organization_id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  city: string | null;
  state: string | null;
  status: ClientStatusDb;
  created_at: string;
  updated_at: string;
}

export interface CaseRecord {
  id: string;
  organization_id: string;
  client_id: string;
  practice_area_code: string;
  benefit_type: string;
  stage: CaseStageDb;
  status: CaseStatusDb;
  protocol_reference: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskRecord {
  id: string;
  organization_id: string;
  title: string;
  description: string | null;
  due_date: string | null;
  priority: TaskPriorityDb;
  status: TaskStatusDb;
  client_id: string | null;
  case_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface LeadInput {
  name: string;
  phone?: string | null;
  email?: string | null;
  benefit_interest?: string | null;
  origin: string;
  notes?: string;
}

export interface ClientInput {
  full_name: string;
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  state?: string | null;
}

export interface CaseInput {
  client_id: string;
  practice_area_code: string;
  benefit_type: string;
  stage?: CaseStageDb;
  protocol_reference?: string | null;
}

export interface TaskInput {
  title: string;
  description?: string | null;
  due_date?: string | null;
  priority?: TaskPriorityDb;
  client_id?: string | null;
  case_id?: string | null;
}

function getClient() {
  if (!supabase) {
    throw new Error(
      "A conexão com o banco não está configurada. Confira as variáveis públicas do Supabase.",
    );
  }
  return supabase;
}

function throwIfError(error: { message: string } | null) {
  if (error)
    throw Object.assign(new Error(error.message), {
      code: "code" in error ? error.code : undefined,
    });
}

function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toLocaleUpperCase("pt-BR") ?? "")
    .join("");
}

function toneForIndex(index: number): "lavender" | "mint" | "peach" | "blue" {
  return (["lavender", "mint", "peach", "blue"] as const)[index % 4];
}

function formatDueDate(
  value: string | null,
  todayKey: string,
  tomorrowKey: string,
): string {
  if (!value) return "Sem vencimento";
  if (value === todayKey) return "Hoje";
  if (value === tomorrowKey) return "Amanhã";
  const date = new Date(`${value}T12:00:00`);
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "short",
  }).format(date);
}

export async function getLeads(organizationId: string): Promise<LeadRecord[]> {
  const pageSize = 500;
  const rows: LeadRecord[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await getClient()
      .from("leads")
      .select("*")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + pageSize - 1);
    throwIfError(error);
    rows.push(...((data ?? []) as LeadRecord[]));
    if (!data || data.length < pageSize) return rows;
  }
}

export async function createLead(
  organizationId: string,
  input: LeadInput,
): Promise<LeadRecord> {
  const { data, error } = await getClient()
    .from("leads")
    .insert({
      organization_id: organizationId,
      name: input.name.trim(),
      phone: input.phone?.trim() || null,
      email: input.email?.trim().toLocaleLowerCase("pt-BR") || null,
      benefit_interest: input.benefit_interest?.trim() || null,
      origin: input.origin,
      notes: input.notes?.trim() ?? "",
    })
    .select("*")
    .single();
  throwIfError(error);
  return data as LeadRecord;
}

export async function updateLeadStatus(
  organizationId: string,
  leadId: string,
  status: LeadStatusDb,
): Promise<void> {
  const { error } = await getClient()
    .from("leads")
    .update({ status })
    .eq("organization_id", organizationId)
    .eq("id", leadId);
  throwIfError(error);
}

export async function convertLeadToClient(leadId: string): Promise<string> {
  const { data, error } = await getClient().rpc("convert_lead_to_client", {
    p_lead_id: leadId,
  });
  throwIfError(error);
  if (typeof data !== "string") {
    throw new Error("A conversão não retornou o identificador do cliente.");
  }
  return data;
}

export async function deleteLead(
  organizationId: string,
  leadId: string,
): Promise<void> {
  const { data, error } = await getClient()
    .from("leads")
    .delete()
    .eq("organization_id", organizationId)
    .eq("id", leadId)
    .select("id")
    .single();
  throwIfError(error);
  if (data?.id !== leadId)
    throw new Error(
      "Não foi possível confirmar a alteração. Confira o acesso e atualize a lista.",
    );
}

export async function getClients(
  organizationId: string,
): Promise<ClientRecord[]> {
  const pageSize = 500;
  const rows: ClientRecord[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await getClient()
      .from("clients")
      .select("*")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + pageSize - 1);
    throwIfError(error);
    rows.push(...((data ?? []) as ClientRecord[]));
    if (!data || data.length < pageSize) return rows;
  }
}

export async function createClientRecord(
  organizationId: string,
  input: ClientInput,
): Promise<ClientRecord> {
  const { data, error } = await getClient()
    .from("clients")
    .insert({
      organization_id: organizationId,
      full_name: input.full_name.trim(),
      phone: input.phone?.trim() || null,
      email: input.email?.trim().toLocaleLowerCase("pt-BR") || null,
      city: input.city?.trim() || null,
      state: input.state?.trim().toUpperCase() || null,
    })
    .select("*")
    .single();
  throwIfError(error);
  return data as ClientRecord;
}

export async function updateClientStatus(
  organizationId: string,
  clientId: string,
  status: ClientStatusDb,
): Promise<void> {
  const { error } = await getClient()
    .from("clients")
    .update({ status })
    .eq("organization_id", organizationId)
    .eq("id", clientId);
  throwIfError(error);
}

export async function deleteClient(
  organizationId: string,
  clientId: string,
): Promise<void> {
  const { data, error } = await getClient()
    .from("clients")
    .delete()
    .eq("organization_id", organizationId)
    .eq("id", clientId)
    .select("id")
    .single();
  throwIfError(error);
  if (data?.id !== clientId)
    throw new Error(
      "Não foi possível confirmar a alteração. Confira o acesso e atualize a lista.",
    );
}

export interface PracticeAreaRecord {
  code: string;
  name: string;
  description: string;
  sort_order: number;
  is_enabled: boolean;
}

interface PracticeAreaCatalogRow {
  code: string;
  name: string;
  description: string;
  sort_order: number;
}

export async function getOrganizationPracticeAreas(
  organizationId: string,
): Promise<PracticeAreaRecord[]> {
  if (!organizationId) throw new Error("Nenhum escritório está selecionado.");
  const db = getClient();
  const { data: catalog, error: catalogError } = await db
    .from("practice_area_catalog")
    .select("code, name, description, sort_order")
    .eq("is_active", true)
    .order("sort_order", { ascending: true });
  throwIfError(catalogError);

  const { data: enabledRows, error: enabledError } = await db
    .from("organization_practice_areas")
    .select("practice_area_code")
    .eq("organization_id", organizationId);
  throwIfError(enabledError);

  const enabledCodes = new Set(
    (enabledRows ?? []).map((row) => row.practice_area_code as string),
  );
  return ((catalog ?? []) as PracticeAreaCatalogRow[]).map((area) => ({
    ...area,
    is_enabled: enabledCodes.has(area.code),
  }));
}

export async function enableOrganizationPracticeArea(
  organizationId: string,
  practiceAreaCode: string,
  enabledBy: string,
): Promise<void> {
  if (!organizationId || !practiceAreaCode || !enabledBy) {
    throw new Error(
      "Não foi possível identificar o escritório, a especialidade ou o usuário.",
    );
  }
  const { error } = await getClient()
    .from("organization_practice_areas")
    .insert({
      organization_id: organizationId,
      practice_area_code: practiceAreaCode,
      enabled_by: enabledBy,
    });
  if (error && "code" in error && error.code === "23505") {
    throw new Error("Esta especialidade já está habilitada no escritório.");
  }
  throwIfError(error);
}

export async function disableOrganizationPracticeArea(
  organizationId: string,
  practiceAreaCode: string,
): Promise<void> {
  if (!organizationId || !practiceAreaCode) {
    throw new Error(
      "Não foi possível identificar o escritório ou a especialidade.",
    );
  }
  const { error } = await getClient()
    .from("organization_practice_areas")
    .delete()
    .eq("organization_id", organizationId)
    .eq("practice_area_code", practiceAreaCode);
  if (error && "code" in error && error.code === "23503") {
    throw new Error(
      "Esta especialidade não pode ser desativada porque existem casos vinculados a ela.",
    );
  }
  throwIfError(error);
}
export async function getCases(organizationId: string): Promise<CaseRecord[]> {
  const pageSize = 500;
  const rows: CaseRecord[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await getClient()
      .from("cases")
      .select("*")
      .eq("organization_id", organizationId)
      .order("updated_at", { ascending: false })
      .order("id")
      .range(from, from + pageSize - 1);
    throwIfError(error);
    rows.push(...((data ?? []) as CaseRecord[]));
    if (!data || data.length < pageSize) return rows;
  }
}

export async function createCase(
  organizationId: string,
  input: CaseInput,
): Promise<CaseRecord> {
  const { data, error } = await getClient()
    .from("cases")
    .insert({
      organization_id: organizationId,
      client_id: input.client_id,
      practice_area_code: input.practice_area_code,
      benefit_type: input.benefit_type.trim(),
      stage: input.stage ?? "triage",
      protocol_reference: input.protocol_reference?.trim() || null,
    })
    .select("*")
    .single();
  throwIfError(error);
  return data as CaseRecord;
}

export async function updateCaseStage(
  organizationId: string,
  caseId: string,
  stage: CaseStageDb,
): Promise<void> {
  const nextStatus =
    stage === "concluded"
      ? "closed"
      : stage === "archived"
        ? "archived"
        : "active";
  const { error } = await getClient()
    .from("cases")
    .update({ stage, status: nextStatus })
    .eq("organization_id", organizationId)
    .eq("id", caseId);
  throwIfError(error);
}

export async function deleteCase(
  organizationId: string,
  caseId: string,
): Promise<void> {
  const { data, error } = await getClient()
    .from("cases")
    .delete()
    .eq("organization_id", organizationId)
    .eq("id", caseId)
    .select("id")
    .single();
  throwIfError(error);
  if (data?.id !== caseId)
    throw new Error(
      "Não foi possível confirmar a alteração. Confira o acesso e atualize a lista.",
    );
}

export async function getTasks(
  organizationId: string,
  caseId?: string,
): Promise<TaskRecord[]> {
  const pageSize = 500;
  const tasks: TaskRecord[] = [];
  for (let from = 0; ; from += pageSize) {
    let query = getClient()
      .from("tasks")
      .select("*")
      .eq("organization_id", organizationId);
    if (caseId) query = query.eq("case_id", caseId);
    const { data, error } = await query
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + pageSize - 1);
    throwIfError(error);
    tasks.push(...((data ?? []) as TaskRecord[]));
    if (!data || data.length < pageSize) return tasks;
  }
}

export async function createTask(
  organizationId: string,
  input: TaskInput,
): Promise<TaskRecord> {
  const { data, error } = await getClient()
    .from("tasks")
    .insert({
      organization_id: organizationId,
      title: input.title.trim(),
      description: input.description?.trim() || null,
      due_date: input.due_date || null,
      priority: input.priority ?? "medium",
      client_id: input.client_id || null,
      case_id: input.case_id || null,
    })
    .select("*")
    .single();
  if (error || !data?.id || data.organization_id !== organizationId) {
    throw new Error(
      "Não consegui confirmar o salvamento. Confira a lista antes de repetir.",
    );
  }
  return data as TaskRecord;
}

// Sem uma linha autorizada de volta, o cliente não pode confirmar a alteração.
function confirmTaskChange(
  result: { data: { id: string } | null; error: unknown },
  taskId: string,
) {
  if (result.error || result.data?.id !== taskId) {
    throw new Error(
      "Não foi possível confirmar a alteração. Confira o acesso e atualize a lista.",
    );
  }
}

export async function updateTaskStatus(
  organizationId: string,
  taskId: string,
  status: TaskStatusDb,
): Promise<void> {
  const result = await getClient()
    .from("tasks")
    .update({ status })
    .eq("organization_id", organizationId)
    .eq("id", taskId)
    .select("id")
    .single();
  confirmTaskChange(result, taskId);
}

export async function updateTaskDueDate(
  organizationId: string,
  taskId: string,
  originalDay: string | null,
  newDay: string | null,
): Promise<void> {
  const query = getClient()
    .from("tasks")
    .update({ due_date: newDay })
    .eq("organization_id", organizationId)
    .eq("id", taskId)
    .in("status", ["pending", "in_progress"]);
  const current = originalDay
    ? query.eq("due_date", originalDay)
    : query.is("due_date", null);
  confirmTaskChange(await current.select("id").single(), taskId);
}

export async function deleteTask(
  organizationId: string,
  taskId: string,
): Promise<void> {
  const result = await getClient()
    .from("tasks")
    .delete()
    .eq("organization_id", organizationId)
    .eq("id", taskId)
    .select("id")
    .single();
  confirmTaskChange(result, taskId);
}

export async function getDashboardData(
  organizationId: string,
): Promise<DashboardData> {
  const db = getClient();
  const todayKey = taskToday();
  const tomorrowKey = shiftTaskDay(todayKey, 1);
  const openStatuses: TaskStatusDb[] = ["pending", "in_progress"];
  const countOpenTasks = () =>
    db
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .in("status", openStatuses);

  const [
    leadsCount,
    clientsCount,
    casesCount,
    tasksCount,
    todayTasksCount,
    leadsResult,
    tasksResult,
  ] = await Promise.all([
    db
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .in("status", ["new", "contacted", "qualified"]),
    db
      .from("clients")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("status", "active"),
    db
      .from("cases")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .eq("status", "active"),
    countOpenTasks(),
    countOpenTasks().eq("due_date", todayKey),
    db
      .from("leads")
      .select("id, name, origin, benefit_interest, status")
      .eq("organization_id", organizationId)
      .order("created_at", { ascending: false })
      .limit(5),
    db
      .from("tasks")
      .select("id, title, due_date, priority, status")
      .eq("organization_id", organizationId)
      .in("status", openStatuses)
      .order("due_date", { ascending: true, nullsFirst: false })
      .limit(4),
  ]);

  for (const result of [
    leadsCount,
    clientsCount,
    casesCount,
    tasksCount,
    todayTasksCount,
    leadsResult,
    tasksResult,
  ]) {
    throwIfError(result.error);
  }

  const leads = (leadsResult.data ?? []) as Array<{
    id: string;
    name: string;
    origin: string;
    benefit_interest: string | null;
    status: LeadStatusDb;
  }>;
  const tasks = (tasksResult.data ?? []) as Array<{
    id: string;
    title: string;
    due_date: string | null;
    priority: TaskPriorityDb;
    status: TaskStatusDb;
  }>;
  const pendingTaskCount = tasksCount.count ?? 0;

  return {
    stats: [
      {
        label: "Leads ativos",
        value: String(leadsCount.count ?? 0).padStart(2, "0"),
        icon: "leads",
        iconTone: "lavender",
        sparkTone: "purple",
        foot: [{ text: "Registros do escritório" }],
      },
      {
        label: "Clientes",
        value: String(clientsCount.count ?? 0).padStart(2, "0"),
        icon: "clients",
        iconTone: "mint",
        sparkTone: "green",
        foot: [{ text: "Cadastros ativos" }],
      },
      {
        label: "Casos em andamento",
        value: String(casesCount.count ?? 0).padStart(2, "0"),
        icon: "cases",
        iconTone: "peach",
        sparkTone: "orange",
        foot: [{ text: "Casos ativos" }],
      },
      {
        label: "Tarefas abertas",
        value: String(pendingTaskCount).padStart(2, "0"),
        icon: "tasks",
        iconTone: "blue",
        sparkTone: "blue",
        foot: [
          {
            className: "urgent-note",
            text: `${todayTasksCount.count ?? 0} para hoje`,
          },
        ],
      },
    ],
    tasks: tasks.map((task, index) => ({
      id: task.id,
      title: task.title,
      person: "Tarefa do escritório",
      time: formatDueDate(task.due_date, todayKey, tomorrowKey),
      tone: toneForIndex(index),
      initials: "NE",
    })),
    leads: leads.map((lead, index) => ({
      id: lead.id,
      name: lead.name,
      origin: lead.origin,
      benefit: lead.benefit_interest ?? "Não informado",
      status: lead.status,
      initials: initials(lead.name),
      tone: toneForIndex(index),
    })),
  };
}
