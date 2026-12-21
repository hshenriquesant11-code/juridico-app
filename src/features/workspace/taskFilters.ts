import type { TaskRecord } from "../../repositories/operationalRepository";

// Mesmo fuso dos alertas judiciais e do roteiro de avisos no banco.
// O vencimento é uma data civil, nunca um instante a converter entre fusos.
export const taskTimeZone = "America/Sao_Paulo";
const dateFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: taskTimeZone,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const timeFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: taskTimeZone,
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
export function taskToday(now = new Date()) {
  return dateFormat.format(now);
}

export function taskHour(now: Date) {
  return Number(timeFormat.format(now).slice(0, 2));
}

export function untilTaskMidnight(now: Date) {
  const [h, m, s] = timeFormat.format(now).split(":").map(Number);
  return ((24 - h) * 3600 - m * 60 - s) * 1000 - now.getMilliseconds();
}

export function validTaskDay(day: string | null): day is string {
  if (!day || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(day)) return false;
  const value = new Date(day + "T12:00:00Z");
  return (
    Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === day
  );
}

export function shiftTaskDay(day: string, amount: number) {
  const date = new Date(day + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function taskWeek(today: string) {
  const weekday = new Date(today + "T12:00:00Z").getUTCDay();
  const start = shiftTaskDay(today, -((weekday + 6) % 7));
  return { start, end: shiftTaskDay(start, 6) };
}

export const taskFilterLabels = {
  todas: "Todas",
  pendentes: "Pendentes",
  concluidas: "Concluídas",
  hoje: "Pendentes de hoje",
  atrasadas: "Atrasadas",
  futuras: "Pendentes futuras",
  "sem-data": "Pendentes sem vencimento",
  semana: "Pendentes desta semana",
  "concluidas-semana": "Concluídas com vencimento nesta semana",
  proximas: "Pendentes nos próximos 7 dias",
} as const;

export type TaskFilter = keyof typeof taskFilterLabels;

export function taskFilterPath(filter: TaskFilter) {
  return filter === "todas" ? "/tarefas" : "/tarefas?filtro=" + filter;
}

export function isTaskFilter(value: string | null): value is TaskFilter {
  return !!value && Object.hasOwn(taskFilterLabels, value);
}

export function filterTasks<T extends Pick<TaskRecord, "status" | "due_date">>(
  tasks: readonly T[],
  filter: TaskFilter,
  today: string,
): T[] {
  const { start, end } = taskWeek(today);
  const nextWeek = shiftTaskDay(today, 7);
  return tasks.filter(({ status, due_date: day }) => {
    const pending = status === "pending" || status === "in_progress";
    const thisWeek = !!day && day >= start && day <= end;
    switch (filter) {
      case "todas":
        return true;
      case "pendentes":
        return pending;
      case "concluidas":
        return status === "completed";
      case "hoje":
        return pending && day === today;
      case "atrasadas":
        return pending && !!day && day < today;
      case "futuras":
        return pending && !!day && day > today;
      case "sem-data":
        return pending && !day;
      case "semana":
        return pending && thisWeek;
      case "concluidas-semana":
        return status === "completed" && thisWeek;
      case "proximas":
        return pending && !!day && day > today && day <= nextWeek;
    }
  });
}
