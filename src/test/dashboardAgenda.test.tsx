import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CalendarPanel } from "../features/dashboard/CalendarPanel";
import { DashboardPage } from "../features/dashboard/DashboardPage";
import {
  getDashboardData,
  getTasks,
  type TaskRecord,
} from "../repositories/operationalRepository";

vi.mock("../app/providers/OrganizationContext", () => ({
  useOrganization: () => ({ organization: { id: "org-a", name: "Teste" } }),
}));

const today = "2026-12-31";
const tomorrow = "2027-01-01";
function task(
  title: string,
  due_date: string | null = today,
  status: TaskRecord["status"] = "pending",
  priority: TaskRecord["priority"] = "medium",
) {
  return {
    id: title,
    organization_id: "org-a",
    title,
    due_date,
    status,
    priority,
  };
}
type Row = ReturnType<typeof task>;
let rows: Row[];

// O cliente simulado aplica os filtros e o limite do repositório real.
vi.mock("../lib/supabase/client", () => ({
  supabase: {
    from(table: string) {
      let matches = table === "tasks" ? [...rows] : [];
      let countOnly = false;
      return {
        error: null,
        get count() {
          return countOnly ? matches.length : null;
        },
        get data() {
          return countOnly ? null : matches;
        },
        select(_fields: string, options?: { head: boolean; count: string }) {
          countOnly = options?.head === true && options.count === "exact";
          return this;
        },
        eq(key: keyof Row, value: string) {
          matches = matches.filter((row) => row[key] === value);
          return this;
        },
        in(key: keyof Row, values: string[]) {
          matches = matches.filter((row) => values.includes(row[key] ?? ""));
          return this;
        },
        order(key: string) {
          if (key === "due_date") {
            matches.sort((a, b) =>
              (a.due_date ?? "z").localeCompare(b.due_date ?? "z"),
            );
          }
          return this;
        },
        range(from: number, to: number) {
          matches = matches.slice(from, to + 1);
          return this;
        },
        limit(n: number) {
          matches = matches.slice(0, n);
          return this;
        },
      };
    },
  },
}));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-31T23:59:59-03:00"));
  rows = [];
});

afterEach(() => {
  vi.useRealTimers();
});

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function mount(page: React.ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
  // O painel monta a agenda depois de receber os indicadores.
  await advance(10);
  await advance(10);
}

describe("Resumo de tarefas do escritório", () => {
  it("inclui na agenda tarefas além da primeira página sem misturar escritórios", async () => {
    rows = Array.from({ length: 1001 }, (_, i) => task("Tarefa " + i));
    rows.push({ ...task("Externa"), organization_id: "org-b" });
    const result = await getTasks("org-a");
    expect(result).toHaveLength(1001);
    expect(result.at(-1)?.title).toBe("Tarefa 1000");
    expect(new Set(result.map((x) => x.id)).size).toBe(1001);
  });
  it("conta as três abertas de hoje mesmo com quatro atrasadas na prévia", async () => {
    rows = [
      task("Uma"),
      task("Duas", today, "in_progress"),
      task("Três"),
      task("Finalizada", today, "completed"),
      task("Cancelada", today, "canceled"),
      { ...task("Externa"), organization_id: "org-b" },
      ...[1, 2, 3, 4].map((n) => task(`Atrasada ${n}`, "2026-12-30")),
    ];
    const data = await getDashboardData("org-a");
    expect(data.stats.find((stat) => stat.icon === "tasks")).toMatchObject({
      value: "07",
      foot: [{ text: "3 para hoje" }],
    });
    expect(data.tasks.map((item) => item.title)).toEqual([
      "Atrasada 1",
      "Atrasada 2",
      "Atrasada 3",
      "Atrasada 4",
    ]);
  });

  it("usa a mesma data de Brasília para o indicador e os rótulos na virada de ano", async () => {
    rows = [task("A"), task("B", tomorrow), task("C", null)];
    const data = await getDashboardData("org-a");
    expect(data.stats.find((stat) => stat.icon === "tasks")).toMatchObject({
      value: "03",
      foot: [{ text: "1 para hoje" }],
    });
    expect(data.tasks.map((item) => item.time)).toEqual([
      "Hoje",
      "Amanhã",
      "Sem vencimento",
    ]);
  });

  it("permite que o total de hoje ultrapasse o tamanho da prévia", async () => {
    rows = Array.from({ length: 6 }, (_, index) => task(`Prazo ${index}`));
    const data = await getDashboardData("org-a");
    expect(data.tasks).toHaveLength(4);
    expect(data.stats.find((stat) => stat.icon === "tasks")).toMatchObject({
      value: "06",
      foot: [{ text: "6 para hoje" }],
    });
  });
});

describe("Agenda no painel", () => {
  it("prioriza urgentes abertas, expande no mesmo dia e recolhe ao mudar de data", async () => {
    rows = [
      task("Arquivada", today, "completed", "high"),
      task("Cancelada", today, "canceled", "high"),
      task("Rotina", today, "pending", "low"),
      task("Revisão"),
      task("Urgente", today, "in_progress", "high"),
      task("Prazo", today, "pending", "high"),
      task("Outro dia", tomorrow),
    ];
    await mount(<CalendarPanel />);
    const titles = () =>
      screen
        .getAllByText(/Arquivada|Rotina|Revisão|Urgente|Prazo/)
        .map((node) => node.textContent);
    expect(titles()).toEqual(["Urgente", "Prazo", "Revisão"]);
    const toggle = screen.getByRole("button", { name: "Ver mais 2 tarefas" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(titles()).toEqual([
      "Urgente",
      "Prazo",
      "Revisão",
      "Rotina",
      "Arquivada",
    ]);
    expect(screen.queryByText("Cancelada")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar menos" }));
    expect(titles()).toEqual(["Urgente", "Prazo", "Revisão"]);
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole("button", { name: "Próximo mês" }));
    expect(screen.getByText("Outro dia")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: /31 de dezembro de 2026/ }),
    );
    expect(
      screen.getByRole("button", { name: "Ver mais 2 tarefas" }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("vira o dia em Brasília, atualiza os rótulos e acompanha hoje sem escolha manual", async () => {
    rows = [task("A"), task("B", tomorrow), task("C", tomorrow)];
    await mount(<DashboardPage />);
    expect(screen.getByText("1 para hoje")).toBeInTheDocument();
    const list = () =>
      within(screen.getByRole("article", { name: "Suas tarefas" }));
    const ring = () =>
      within(
        screen.getByRole("group", { name: "Filtrar tarefas por vencimento" }),
      );
    expect(list().getAllByText("Amanhã")).toHaveLength(2);
    expect(ring().getByRole("link", { name: "Hoje 1" })).toBeVisible();
    await advance(1000);
    expect(screen.getByText("2 para hoje")).toBeInTheDocument();
    expect(list().getAllByText("Hoje")).toHaveLength(2);
    expect(ring().getByRole("link", { name: "Hoje 2" })).toBeVisible();
    expect(ring().getByRole("link", { name: "Atrasadas 1" })).toBeVisible();
    expect(
      screen.getByRole("slider", { name: "Vencimentos por dia" }),
    ).toHaveAttribute("aria-valuetext", "01/01 · 2 tarefas");
    expect(screen.queryByText("Amanhã")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /1 de janeiro de 2027/,
        pressed: true,
      }),
    ).toHaveAttribute("aria-current", "date");
  });

  it("preserva a escolha e recarrega os dados ao retornar à aba após a virada", async () => {
    rows = [task("Inicial")];
    await mount(<DashboardPage />);
    fireEvent.click(
      screen.getByRole("button", { name: /30 de dezembro de 2026/ }),
    );
    rows = [
      task("Nova da seleção", "2026-12-30"),
      task("B", tomorrow),
      task("C", tomorrow),
    ];
    vi.setSystemTime(new Date("2027-01-01T08:00:00-03:00"));
    fireEvent(document, new Event("visibilitychange"));
    await advance(10);
    expect(screen.getByText("2 para hoje")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Bom dia" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: /30 de dezembro de 2026/,
        pressed: true,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Nova da seleção", {
        selector: ".calendar-task-copy strong",
      }),
    ).toBeInTheDocument();
  });
});

it("atualiza a cena ao anoitecer sem recarregar os dados do escritório", async () => {
  vi.setSystemTime(new Date("2027-01-01T17:59:59-03:00"));
  rows = [task("Agendar reunião", tomorrow)];
  await mount(<DashboardPage />);
  const hero = () =>
    screen.getByRole("region", { name: "Próxima ação do escritório" });
  expect(hero()).toHaveAttribute("data-sky", "afternoon");
  rows = [];
  await advance(1010);
  expect(hero()).toHaveAttribute("data-sky", "night");
  expect(screen.getByRole("heading", { name: "Boa noite" })).toBeVisible();
  expect(
    screen.getByRole("heading", { name: "1 tarefa vence hoje" }),
  ).toBeVisible();
});
