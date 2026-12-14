import { vi } from "vitest";

const organizationId = "org-test-001";
const now = new Date().toISOString();

let leads = [] as Array<Record<string, unknown>>;
let clients = [] as Array<Record<string, unknown>>;
let cases = [] as Array<Record<string, unknown>>;
let tasks = [] as Array<Record<string, unknown>>;

export function resetOperationalFixtures() {
  leads = [
    {
      id: "lead-001",
      organization_id: organizationId,
      name: "Mariana Oliveira",
      phone: "(91) 90000-0001",
      email: "mariana@example.com",
      benefit_interest: "Aposentadoria por idade",
      origin: "Indicação",
      notes: "",
      status: "new",
      converted_client_id: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: "lead-002",
      organization_id: organizationId,
      name: "João Pedro Santos",
      phone: "(91) 90000-0002",
      email: "joao@example.com",
      benefit_interest: "Benefício por incapacidade temporária",
      origin: "Site",
      notes: "",
      status: "contacted",
      converted_client_id: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: "lead-003",
      organization_id: organizationId,
      name: "Fernanda Costa",
      phone: "(91) 90000-0003",
      email: "fernanda@example.com",
      benefit_interest: "BPC/LOAS",
      origin: "Instagram",
      notes: "",
      status: "qualified",
      converted_client_id: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: "lead-004",
      organization_id: organizationId,
      name: "Carlos Mendes",
      phone: "(91) 90000-0004",
      email: "carlos@example.com",
      benefit_interest: "Aposentadoria especial",
      origin: "Indicação",
      notes: "",
      status: "new",
      converted_client_id: null,
      created_at: now,
      updated_at: now,
    },
  ];
  clients = [
    {
      id: "client-001",
      organization_id: organizationId,
      full_name: "Mariana Oliveira",
      phone: "(91) 90000-0001",
      email: "mariana@example.com",
      city: "Belém",
      state: "PA",
      status: "active",
      created_at: now,
      updated_at: now,
    },
    {
      id: "client-002",
      organization_id: organizationId,
      full_name: "João Pedro Santos",
      phone: "(91) 90000-0002",
      email: "joao@example.com",
      city: "Belém",
      state: "PA",
      status: "active",
      created_at: now,
      updated_at: now,
    },
    {
      id: "client-003",
      organization_id: organizationId,
      full_name: "Fernanda Costa",
      phone: "(91) 90000-0003",
      email: "fernanda@example.com",
      city: "Ananindeua",
      state: "PA",
      status: "active",
      created_at: now,
      updated_at: now,
    },
  ];
  cases = [
    {
      id: "case-2026-0042",
      organization_id: organizationId,
      client_id: "client-001",
      practice_area_code: "previdenciario",
      benefit_type: "Aposentadoria por idade",
      stage: "triage",
      status: "active",
      protocol_reference: "",
      summary: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: "case-2026-0039",
      organization_id: organizationId,
      client_id: "client-002",
      practice_area_code: "previdenciario",
      benefit_type: "Benefício por incapacidade temporária",
      stage: "documents",
      status: "active",
      protocol_reference: "",
      summary: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: "case-2026-0035",
      organization_id: organizationId,
      client_id: "client-003",
      practice_area_code: "previdenciario",
      benefit_type: "BPC/LOAS",
      stage: "administrative",
      status: "active",
      protocol_reference: "",
      summary: null,
      created_at: now,
      updated_at: now,
    },
  ];
  tasks = [
    {
      id: "task-1",
      organization_id: organizationId,
      title: "Retornar contato para Mariana",
      description: null,
      due_date: new Date().toISOString().slice(0, 10),
      priority: "high",
      status: "pending",
      client_id: "client-001",
      case_id: null,
      created_at: now,
      updated_at: now,
    },
    {
      id: "task-2",
      organization_id: organizationId,
      title: "Revisar documentação inicial",
      description: null,
      due_date: new Date().toISOString().slice(0, 10),
      priority: "medium",
      status: "pending",
      client_id: "client-002",
      case_id: "case-2026-0039",
      created_at: now,
      updated_at: now,
    },
    {
      id: "task-3",
      organization_id: organizationId,
      title: "Agendar conversa de triagem",
      description: null,
      due_date: null,
      priority: "medium",
      status: "pending",
      client_id: "client-003",
      case_id: null,
      created_at: now,
      updated_at: now,
    },
  ];
}
resetOperationalFixtures();

const clone = <T>(value: T): T => structuredClone(value);

export const getLeads = vi.fn(async () => clone(leads));
export const getClients = vi.fn(async () => clone(clients));
export const getCases = vi.fn(async () => clone(cases));
export const getTasks = vi.fn(async () => clone(tasks));

export const createLead = vi.fn(
  async (organization_id: string, input: Record<string, unknown>) => {
    const item = {
      ...input,
      id: `lead-${leads.length + 1}`,
      organization_id,
      status: "new",
      converted_client_id: null,
      created_at: now,
      updated_at: now,
    };
    leads.push(item);
    return clone(item);
  },
);
export const updateLeadStatus = vi.fn(
  async (_org: string, id: string, status: string) => {
    leads = leads.map((item) => (item.id === id ? { ...item, status } : item));
  },
);
export const convertLeadToClient = vi.fn(async (id: string) => {
  const lead = leads.find((item) => item.id === id);
  if (!lead) throw new Error("Lead não encontrado");
  const clientId = `client-${clients.length + 1}`;
  clients.push({
    id: clientId,
    organization_id: organizationId,
    full_name: lead.name,
    phone: lead.phone,
    email: lead.email,
    city: null,
    state: null,
    status: "active",
    created_at: now,
    updated_at: now,
  });
  leads = leads.map((item) =>
    item.id === id
      ? { ...item, status: "converted", converted_client_id: clientId }
      : item,
  );
  return clientId;
});
export const deleteLead = vi.fn(async (_org: string, id: string) => {
  leads = leads.filter((item) => item.id !== id);
});

export const createClientRecord = vi.fn(
  async (organization_id: string, input: Record<string, unknown>) => {
    const item = {
      ...input,
      id: `client-${clients.length + 1}`,
      organization_id,
      status: "active",
      created_at: now,
      updated_at: now,
    };
    clients.push(item);
    return clone(item);
  },
);
export const updateClientStatus = vi.fn(
  async (_org: string, id: string, status: string) => {
    clients = clients.map((item) =>
      item.id === id ? { ...item, status } : item,
    );
  },
);
export const deleteClient = vi.fn(async (_org: string, id: string) => {
  clients = clients.filter((item) => item.id !== id);
});

export const createCase = vi.fn(
  async (organization_id: string, input: Record<string, unknown>) => {
    const item = {
      ...input,
      id: `case-${cases.length + 1}`,
      organization_id,
      practice_area_code: String(input.practice_area_code ?? "previdenciario"),
      stage: "triage",
      status: "active",
      protocol_reference: null,
      summary: null,
      created_at: now,
      updated_at: now,
    };
    cases.push(item);
    return clone(item);
  },
);
export const updateCaseStage = vi.fn(
  async (_org: string, id: string, stage: string) => {
    cases = cases.map((item) =>
      item.id === id
        ? {
            ...item,
            stage,
            status: stage === "concluded" ? "closed" : item.status,
          }
        : item,
    );
  },
);
export const deleteCase = vi.fn(async (_org: string, id: string) => {
  cases = cases.filter((item) => item.id !== id);
});

export const createTask = vi.fn(
  async (organization_id: string, input: Record<string, unknown>) => {
    const item = {
      ...input,
      id: `task-${tasks.length + 1}`,
      organization_id,
      priority: input.priority ?? "medium",
      status: "pending",
      created_at: now,
      updated_at: now,
    };
    tasks.push(item);
    return clone(item);
  },
);
export const updateTaskStatus = vi.fn(
  async (_org: string, id: string, status: string) => {
    tasks = tasks.map((item) => (item.id === id ? { ...item, status } : item));
  },
);
export const deleteTask = vi.fn(async (_org: string, id: string) => {
  tasks = tasks.filter((item) => item.id !== id);
});

type MockPracticeArea = {
  code: string;
  name: string;
  description: string;
  sort_order: number;
  is_enabled: boolean;
};

let practiceAreas = [] as MockPracticeArea[];

export function resetPracticeAreaFixtures() {
  practiceAreas = [
    {
      code: "previdenciario",
      name: "Previdenciário",
      description: "Benefícios, revisões e demandas previdenciárias.",
      sort_order: 10,
      is_enabled: true,
    },
    {
      code: "trabalhista",
      name: "Trabalhista",
      description: "Demandas individuais e consultoria em Direito do Trabalho.",
      sort_order: 20,
      is_enabled: false,
    },
    {
      code: "civil",
      name: "Cível",
      description: "Obrigações, contratos e responsabilidade civil.",
      sort_order: 30,
      is_enabled: false,
    },
    {
      code: "familia_sucessoes",
      name: "Família e Sucessões",
      description: "Família, inventários, partilhas e sucessões.",
      sort_order: 40,
      is_enabled: false,
    },
    {
      code: "consumidor",
      name: "Consumidor",
      description: "Relações de consumo e fornecedores.",
      sort_order: 50,
      is_enabled: false,
    },
    {
      code: "empresarial",
      name: "Empresarial",
      description: "Societário e contratos empresariais.",
      sort_order: 60,
      is_enabled: false,
    },
    {
      code: "tributario",
      name: "Tributário",
      description: "Consultoria e contencioso tributário.",
      sort_order: 70,
      is_enabled: false,
    },
    {
      code: "criminal",
      name: "Criminal",
      description: "Atuação consultiva e contenciosa criminal.",
      sort_order: 80,
      is_enabled: false,
    },
    {
      code: "imobiliario",
      name: "Imobiliário",
      description: "Contratos, regularização e conflitos imobiliários.",
      sort_order: 90,
      is_enabled: false,
    },
    {
      code: "administrativo",
      name: "Administrativo",
      description: "Relações com a Administração Pública.",
      sort_order: 100,
      is_enabled: false,
    },
    {
      code: "outros",
      name: "Outras áreas",
      description: "Área jurídica não listada no catálogo.",
      sort_order: 999,
      is_enabled: false,
    },
  ];
}

resetPracticeAreaFixtures();

export const getOrganizationPracticeAreas = vi.fn(async () =>
  clone(practiceAreas),
);
export const enableOrganizationPracticeArea = vi.fn(
  async (_org: string, code: string, user: string) => {
    if (!user) {
      throw new Error("Usuário não identificado.");
    }

    practiceAreas = practiceAreas.map((area) =>
      area.code === code ? { ...area, is_enabled: true } : area,
    );
  },
);
export const disableOrganizationPracticeArea = vi.fn(
  async (_org: string, code: string) => {
    practiceAreas = practiceAreas.map((area) =>
      area.code === code ? { ...area, is_enabled: false } : area,
    );
  },
);
export const getDashboardData = vi.fn(async () => ({
  stats: [
    {
      label: "Leads ativos",
      value: String(
        leads.filter((item) =>
          ["new", "contacted", "qualified"].includes(String(item.status)),
        ).length,
      ).padStart(2, "0"),
      icon: "leads",
      iconTone: "lavender",
      sparkTone: "purple",
      foot: [{ text: "Registros do escritório" }],
    },
    {
      label: "Clientes",
      value: String(clients.length).padStart(2, "0"),
      icon: "clients",
      iconTone: "mint",
      sparkTone: "green",
      foot: [{ text: "Cadastros ativos" }],
    },
    {
      label: "Casos em andamento",
      value: String(cases.length).padStart(2, "0"),
      icon: "cases",
      iconTone: "peach",
      sparkTone: "orange",
      foot: [{ text: "Casos ativos" }],
    },
    {
      label: "Tarefas abertas",
      value: String(
        tasks.filter((item) =>
          ["pending", "in_progress"].includes(String(item.status)),
        ).length,
      ).padStart(2, "0"),
      icon: "tasks",
      iconTone: "blue",
      sparkTone: "blue",
      foot: [{ text: "Pendências do escritório" }],
    },
  ],
  tasks: tasks
    .filter((item) => ["pending", "in_progress"].includes(String(item.status)))
    .slice(0, 3)
    .map((item, index) => ({
      id: String(item.id),
      title: String(item.title),
      person: "Tarefa do escritório",
      time: "Hoje",
      tone: (["lavender", "mint", "peach", "blue"] as const)[index % 4],
      initials: "NE",
    })),
  leads: leads.slice(0, 3).map((item, index) => ({
    id: String(item.id),
    name: String(item.name),
    origin: String(item.origin),
    benefit: String(item.benefit_interest ?? "Não informado"),
    status: String(item.status),
    initials: String(item.name)
      .split(" ")
      .slice(0, 2)
      .map((part) => part[0])
      .join(""),
    tone: (["lavender", "mint", "peach", "blue"] as const)[index % 4],
  })),
}));
