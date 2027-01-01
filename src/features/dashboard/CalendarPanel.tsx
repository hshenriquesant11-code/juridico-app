import { useId, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { taskToday, validTaskDay } from "../workspace/taskFilters";
import { useQuery } from "@tanstack/react-query";
import { useOrganization } from "../../app/providers/OrganizationContext";
import {
  getTasks,
  type TaskRecord,
} from "../../repositories/operationalRepository";

const weekDays = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"];
const previewSize = 3;
const priorityOrder = { high: 0, medium: 1, low: 2 };

const priorityLabels: Record<TaskRecord["priority"], string> = {
  low: "Baixa prioridade",
  medium: "Prioridade média",
  high: "Alta prioridade",
};

const statusLabels: Record<TaskRecord["status"], string> = {
  pending: "Pendente",
  in_progress: "Em andamento",
  completed: "Concluída",
  canceled: "Cancelada",
};

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatSelectedDate(date: Date) {
  return new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
  }).format(date);
}

function taskCount(count: number) {
  return `${count} ${count === 1 ? "tarefa" : "tarefas"}`;
}

function DayTasks({ tasks }: { tasks: TaskRecord[] }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const ordered = [...tasks].sort(
    (a, b) =>
      Number(a.status === "completed") - Number(b.status === "completed") ||
      priorityOrder[a.priority] - priorityOrder[b.priority],
  );
  const remaining = ordered.length - previewSize;
  const visible = expanded ? ordered : ordered.slice(0, previewSize);

  return (
    <>
      <div id={listId}>
        {visible.map((task) => (
          <div className="calendar-task-item" key={task.id}>
            <span
              className={`calendar-task-marker priority-${task.priority}`}
            />
            <div className="calendar-task-copy">
              <strong>{task.title}</strong>
              <span>
                {priorityLabels[task.priority]} · {statusLabels[task.status]}
              </span>
            </div>
          </div>
        ))}
      </div>
      {remaining > 0 && (
        <button
          type="button"
          className="text-button calendar-task-overflow"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((current) => !current)}
        >
          {expanded ? "Mostrar menos" : `Ver mais ${taskCount(remaining)}`}
        </button>
      )}
    </>
  );
}

export function CalendarPanel({ today = new Date() }: { today?: Date }) {
  const { organization } = useOrganization();
  const organizationId = organization?.id ?? "";
  const [search, setSearch] = useSearchParams();
  const todayKey = taskToday(today);
  const requested = search.get("dia");
  const selectedKey = validTaskDay(requested) ? requested : todayKey;
  const selectedDate = new Date(selectedKey + "T12:00:00");
  function pickDate(date: Date) {
    const params = new URLSearchParams(search);
    params.set("dia", dateKey(date));
    setSearch(params, { replace: true, preventScrollReset: true });
  }

  const tasksQuery = useQuery({
    queryKey: ["tasks", organizationId],
    queryFn: () => getTasks(organizationId),
    enabled: Boolean(organizationId),
  });

  const tasks = useMemo(
    () => (tasksQuery.isSuccess ? tasksQuery.data : []),
    [tasksQuery.data, tasksQuery.isSuccess],
  );
  const tasksByDate = useMemo(() => {
    const grouped = new Map<string, TaskRecord[]>();
    for (const task of tasks) {
      if (!task.due_date || task.status === "canceled") continue;
      const current = grouped.get(task.due_date) ?? [];
      current.push(task);
      grouped.set(task.due_date, current);
    }
    return grouped;
  }, [tasks]);

  const year = selectedDate.getFullYear();
  const month = selectedDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const previousMonthDays = new Date(year, month, 0).getDate();
  const total = firstWeekday + daysInMonth > 35 ? 42 : 35;
  const cells = Array.from({ length: total }, (_, index) => {
    const dayNumber = index - firstWeekday + 1;
    if (dayNumber < 1) {
      return {
        date: new Date(year, month - 1, previousMonthDays + dayNumber),
        inMonth: false,
      };
    }
    if (dayNumber > daysInMonth) {
      return {
        date: new Date(year, month + 1, dayNumber - daysInMonth),
        inMonth: false,
      };
    }
    return { date: new Date(year, month, dayNumber), inMonth: true };
  });

  const monthLabel = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
  }).format(selectedDate);
  const selectedLabel = formatSelectedDate(selectedDate);
  const selectedTasks = tasksByDate.get(selectedKey) ?? [];

  const changeMonth = (amount: number) => {
    pickDate(new Date(year, month + amount, 1));
  };

  return (
    <article className="panel calendar-panel">
      <div className="panel-heading">
        <div>
          <h2>Agenda</h2>
          <p>Datas em horário de Brasília</p>
        </div>
        <Link
          className="text-button calendar-more"
          to={"/tarefas?dia=" + selectedKey}
        >
          Ver tarefas
        </Link>
      </div>

      <div className="calendar-date">
        <button
          className="icon-button calendar-arrow"
          type="button"
          aria-label="Mês anterior"
          onClick={() => changeMonth(-1)}
        >
          ‹
        </button>
        <strong>{monthLabel}</strong>
        <button
          className="icon-button calendar-arrow"
          type="button"
          aria-label="Próximo mês"
          onClick={() => changeMonth(1)}
        >
          ›
        </button>
      </div>

      <div className="calendar-grid calendar-week">
        {weekDays.map((weekday) => (
          <span key={weekday}>{weekday}</span>
        ))}
      </div>

      <div className="calendar-grid calendar-days">
        {cells.map(({ date, inMonth }, index) => {
          const key = dateKey(date);
          const dayTasks = tasksByDate.get(key) ?? [];
          const isSelected = key === selectedKey;
          const isToday = key === todayKey;
          const hasEvent = dayTasks.length > 0;

          return (
            <button
              key={`${key}-${index}`}
              type="button"
              className={`${inMonth ? "" : "muted-day"} ${isSelected ? "selected-day" : ""} ${hasEvent ? "has-event" : ""} ${isToday ? "today-day" : ""}`}
              aria-label={`${new Intl.DateTimeFormat("pt-BR", {
                dateStyle: "full",
              }).format(
                date,
              )}${dayTasks.length ? `, ${taskCount(dayTasks.length)}` : ""}`}
              aria-current={isToday ? "date" : undefined}
              aria-pressed={isSelected}
              onClick={() => pickDate(date)}
            >
              {date.getDate()}
            </button>
          );
        })}
      </div>

      <div className="calendar-bottom calendar-selected">
        <div className="calendar-selection-heading">
          <span className="event-dot" />
          <span>
            <strong>{selectedLabel}</strong>
          </span>
          {tasksQuery.isSuccess && (
            <span className="calendar-event-count">
              {taskCount(selectedTasks.length)}
            </span>
          )}
        </div>

        {!organizationId && (
          <p className="calendar-task-empty">
            Selecione um escritório para ver a agenda.
          </p>
        )}
        {organizationId && tasksQuery.isPending && (
          <p className="calendar-task-empty" role="status">
            Carregando agenda…
          </p>
        )}
        {tasksQuery.isError && (
          <div className="calendar-task-error" role="alert">
            <span>Não foi possível carregar as tarefas.</span>
            <button
              className="text-button"
              type="button"
              onClick={() => void tasksQuery.refetch()}
            >
              Tentar novamente
            </button>
            <span data-nia-recovery="" />
          </div>
        )}
        {organizationId &&
          !tasksQuery.isPending &&
          !tasksQuery.isError &&
          selectedTasks.length === 0 && (
            <p className="calendar-task-empty">
              Nenhuma tarefa cadastrada para esta data.
            </p>
          )}

        {selectedTasks.length > 0 && (
          <DayTasks
            key={`${organizationId}-${selectedKey}`}
            tasks={selectedTasks}
          />
        )}
      </div>
    </article>
  );
}
