import { describe, expect, it } from "vitest";
import {
  filterTasks,
  isTaskFilter,
  taskToday,
  taskWeek,
  validTaskDay,
  taskHour,
  untilTaskMidnight,
  taskFilterPath,
  shiftTaskDay,
  type TaskFilter,
} from "../features/workspace/taskFilters";

describe("Calendário de tarefas e NIA", () => {
  it("respeita a data de Brasília mesmo quando UTC já virou o ano", () => {
    const before = new Date("2027-01-01T02:59:59.970Z");
    const after = new Date("2027-01-01T03:00:00Z");
    expect(taskToday(before)).toBe("2026-12-31");
    expect(taskHour(before)).toBe(23);
    expect(untilTaskMidnight(before)).toBe(30);
    expect(taskToday(after)).toBe("2027-01-01");
    expect(taskHour(after)).toBe(0);
    expect(untilTaskMidnight(after)).toBe(86400000);
  });
  it("mantém a semana de segunda a domingo e os dias civis em anos bissextos", () => {
    expect(taskWeek("2027-01-03")).toEqual({
      start: "2026-12-28",
      end: "2027-01-03",
    });
    expect(taskWeek("2027-01-04")).toEqual({
      start: "2027-01-04",
      end: "2027-01-10",
    });
    expect(shiftTaskDay("2028-02-28", 1)).toBe("2028-02-29");
    expect(validTaskDay("2028-02-29")).toBe(true);
    expect(validTaskDay("2027-02-29")).toBe(false);
    expect(validTaskDay("2027-01-01T00:00:00Z")).toBe(false);
    expect(validTaskDay(null)).toBe(false);
    expect(isTaskFilter("constructor")).toBe(false);
  });
  const today = "2026-12-31";
  const tasks = [
    { id: 1, status: "pending", due_date: "2026-12-27" },
    { id: 2, status: "in_progress", due_date: "2026-12-28" },
    { id: 3, status: "pending", due_date: today },
    { id: 4, status: "in_progress", due_date: "2027-01-03" },
    { id: 5, status: "pending", due_date: "2027-01-07" },
    { id: 6, status: "pending", due_date: "2027-01-08" },
    { id: 7, status: "pending", due_date: null },
    { id: 8, status: "completed", due_date: "2027-01-03" },
    { id: 9, status: "completed", due_date: "2027-01-04" },
    { id: 10, status: "canceled", due_date: today },
  ] as const;
  const groups: Record<TaskFilter, number[]> = {
    todas: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    pendentes: [1, 2, 3, 4, 5, 6, 7],
    concluidas: [8, 9],
    hoje: [3],
    atrasadas: [1, 2],
    futuras: [4, 5, 6],
    semana: [2, 3, 4],
    "sem-data": [7],
    "concluidas-semana": [8],
    proximas: [4, 5],
  };
  for (const [key, ids] of Object.entries(groups)) {
    it("retorna os IDs exatos para " + key, () => {
      if (!isTaskFilter(key)) throw new Error("Filtro inválido");
      expect(filterTasks(tasks, key, today).map((task) => task.id)).toEqual(
        ids,
      );
      expect(taskFilterPath(key)).toBe(
        key === "todas" ? "/tarefas" : "/tarefas?filtro=" + key,
      );
    });
  }
});
