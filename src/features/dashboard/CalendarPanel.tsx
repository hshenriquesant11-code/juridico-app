import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useOrganization } from "../../app/providers/OrganizationContext";
import {
  getTasks,
  type TaskRecord,
} from "../../repositories/operationalRepository";

const weekDays = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"];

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

export function CalendarPanel() {
  const { organization } = useOrganization();
  const organizationId = organization?.id ?? "";
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(() => new Date());

  const tasksQuery = useQuery({
    queryKey: ["tasks", organizationId],
    queryFn: () => getTasks(organizationId),
    enabled: Boolean(organizationId),
  });

  const tasks = useMemo(() => tasksQuery.data ?? [], [tasksQuery.data]);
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

  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  const today = new Date();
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
  }).format(visibleMonth);
  const selectedLabel = formatSelectedDate(selectedDate);
  const selectedTasks = tasksByDate.get(dateKey(selectedDate)) ?? [];

  const changeMonth = (amount: number) => {
    const next = new Date(year, month + amount, 1);
    setVisibleMonth(next);
    setSelectedDate(next);
  };

  return (
    <article className="panel calendar-panel">
      <div className="panel-heading">
        <div>
          <h2>Agenda</h2>
          <p>Tarefas e lembretes do escritório</p>
        </div>
        <Link className="text-button calendar-more" to="/tarefas">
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
          const isSelected = key === dateKey(selectedDate);
          const isToday = key === dateKey(today);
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
              )}${dayTasks.length ? `, ${dayTasks.length} tarefas` : ""}`}
              aria-pressed={isSelected}
              onClick={() => {
                setSelectedDate(date);
                if (!inMonth) {
                  setVisibleMonth(
                    new Date(date.getFullYear(), date.getMonth(), 1),
                  );
                }
              }}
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
          <span className="calendar-event-count">
            {selectedTasks.length}{" "}
            {selectedTasks.length === 1 ? "tarefa" : "tarefas"}
          </span>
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

        {selectedTasks.slice(0, 3).map((task) => (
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
        {selectedTasks.length > 3 && (
          <Link className="text-button calendar-task-overflow" to="/tarefas">
            Ver mais {selectedTasks.length - 3} tarefas
          </Link>
        )}
      </div>
    </article>
  );
}
