import type { TaskRecord } from "../../repositories/operationalRepository";
import { shiftTaskDay, type TaskFilter } from "../workspace/taskFilters";

export const horizons = [7, 14, 30] as const;
export type Horizon = (typeof horizons)[number];
type Deadline = Pick<TaskRecord, "status" | "due_date">;

const groups = [
  ["atrasadas", "Atrasadas"],
  ["hoje", "Hoje"],
  ["futuras", "Futuras"],
  ["sem-data", "Sem data"],
] as const satisfies readonly (readonly [TaskFilter, string])[];

// A faixa começa hoje, inclusive. Fora dela, a tarefa ainda entra no anel.
// Datas civis do escritório permanecem iguais em qualquer fuso do dispositivo.
export function summarizeDeadlines(
  tasks: readonly Deadline[],
  today: string,
  days: Horizon,
) {
  const series = Array.from({ length: days }, (_, index) => ({
    day: shiftTaskDay(today, index),
    count: 0,
  }));
  const byDay = new Map(series.map((item) => [item.day, item]));
  const distribution = groups.map(([filter, label]) => ({
    filter,
    label,
    count: 0,
  }));
  let total = 0;
  let scheduled = 0;
  for (const { status, due_date: day } of tasks) {
    if (status !== "pending" && status !== "in_progress") continue;
    total++;
    const group = !day ? 3 : day < today ? 0 : day === today ? 1 : 2;
    distribution[group].count++;
    const slot = day && byDay.get(day);
    if (slot) {
      slot.count++;
      scheduled++;
    }
  }
  const peak = series.reduce(
    (best, item, index) => (item.count > series[best].count ? index : best),
    0,
  );
  return { series, distribution, scheduled, total, peak };
}

// Controles horizontais entre dois pontos preservam os valores diários sem
// criar picos artificiais ou sugerir números negativos entre dias vazios.
export function deadlineCurve(counts: number[], ceiling: number) {
  const spacing = 600 / (counts.length - 1);
  let previous = 0;
  return counts
    .map((count, index) => {
      const y = 150 * (1 - count / ceiling);
      const x = spacing * index;
      const middle = x - spacing / 2;
      const command =
        index === 0
          ? `M0 ${y}`
          : `C${middle} ${previous} ${middle} ${y} ${x} ${y}`;
      previous = y;
      return command;
    })
    .join(" ");
}
