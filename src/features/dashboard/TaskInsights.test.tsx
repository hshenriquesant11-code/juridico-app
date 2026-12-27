import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { filterTasks } from "../workspace/taskFilters";
import { summarizeDeadlines } from "./insights";
import { TaskInsights } from "./TaskInsights";

const mocks = vi.hoisted(() => ({ getTasks: vi.fn() }));
vi.mock("../../repositories/operationalRepository", () => mocks);

const today = "2026-12-26";
const tasks = [
  { status: "completed", due_date: today },
  { status: "canceled", due_date: today },
  { status: "pending", due_date: today },
  { status: "in_progress", due_date: null },
  { status: "pending", due_date: "2026-12-25" },
  { status: "in_progress", due_date: "2027-01-01" },
  { status: "pending", due_date: "2027-01-01" },
  { status: "pending", due_date: "2027-01-02" },
  { status: "pending", due_date: "2027-01-24" },
  { status: "pending", due_date: "2027-01-25" },
] as const;

function openPanel(data: typeof tasks | readonly []) {
  const cache = new QueryClient();
  cache.setQueryData(["tasks", "outro"], tasks);
  cache.setQueryData(["tasks", "atual"], data);
  const view = render(
    <QueryClientProvider client={cache}>
      <MemoryRouter>
        <TaskInsights organizationId="atual" today={today} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, cache };
}

describe("Indicadores do painel", () => {
  it("separa períodos civis e mantém o anel de acordo com os filtros de tarefas", () => {
    const summary = summarizeDeadlines(tasks, today, 7);
    expect(summary.total).toBe(8);
    expect(summary.series.map((item) => item.count)).toEqual([
      1, 0, 0, 0, 0, 0, 2,
    ]);
    expect(summary.peak).toBe(6);
    for (const { filter, count } of summary.distribution) {
      expect(count).toBe(filterTasks(tasks, filter, today).length);
    }
    expect(summarizeDeadlines(tasks, today, 14).scheduled).toBe(4);
    expect(summarizeDeadlines(tasks, today, 30).scheduled).toBe(5);
  });
  it("navega pelos vencimentos e abre os filtros sem buscar novamente a agenda", () => {
    const { container } = openPanel(tasks);
    expect(screen.getByText(/4 pendências/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "7 dias" }));
    expect(screen.getByText(/3 pendências/)).toBeVisible();
    const slider = screen.getByRole("slider", { name: "Vencimentos por dia" });
    expect(slider).toHaveAttribute("aria-valuetext", "01/01 · 2 tarefas");
    fireEvent.change(slider, { target: { value: "0" } });
    expect(screen.getByRole("link", { name: "Ver 26/12" })).toHaveAttribute(
      "href",
      "/tarefas?dia=2026-12-26",
    );
    expect(screen.getByRole("link", { name: /Sem data/ })).toHaveAttribute(
      "href",
      "/tarefas?filtro=sem-data",
    );
    fireEvent.click(screen.getByRole("button", { name: "30 dias" }));
    expect(screen.getByText(/5 pendências/)).toBeVisible();
    expect(screen.getByRole("button", { name: "30 dias" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(container.querySelector("[style]")).toBeNull();
    expect(mocks.getTasks).not.toHaveBeenCalled();
  });
  it("orienta o início sem exibir dados de outro escritório e atualiza ao receber tarefas", async () => {
    const { cache } = openPanel([]);
    expect(
      screen.getByRole("link", { name: "Organizar tarefas" }),
    ).toHaveAttribute("href", "/tarefas");
    expect(screen.queryByRole("slider")).toBeNull();
    cache.setQueryData(["tasks", "atual"], tasks);
    expect(await screen.findByRole("slider")).toHaveAttribute(
      "aria-valuetext",
      "01/01 · 2 tarefas",
    );
  });
});
