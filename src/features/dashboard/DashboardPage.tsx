import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect } from "react";
import {
  taskFilterPath,
  taskHour,
  taskToday,
  taskTimeZone,
} from "../workspace/taskFilters";
import { useTaskNow } from "../workspace/useTaskToday";
import { Link } from "react-router-dom";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { Icon } from "../../components/ui/Icon";
import {
  getDashboardData,
  updateTaskStatus,
} from "../../repositories/operationalRepository";
import { DayFocus } from "./DayFocus";
import { CalendarPanel } from "./CalendarPanel";
import { TaskInsights } from "./TaskInsights";
import "./dashboard.css";

const dashboardDate = new Intl.DateTimeFormat("pt-BR", {
  timeZone: taskTimeZone,
  weekday: "long",
  day: "2-digit",
  month: "long",
  year: "numeric",
});

function getGreeting(date: Date) {
  const hour = taskHour(date);
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

const statLinks = {
  leads: "/leads",
  clients: "/clientes",
  cases: "/casos",
  tasks: taskFilterPath("pendentes"),
} as const;

const leadStatusLabels: Record<string, string> = {
  new: "Novo",
  contacted: "Contatado",
  qualified: "Qualificado",
  converted: "Convertido",
  lost: "Perdido",
};

function statusClass(status: string) {
  if (status === "new") return "novo";
  if (status === "contacted") return "contatado";
  if (status === "qualified") return "qualificado";
  return "em-analise";
}

export function DashboardPage() {
  const { organization, profileName } = useOrganization();
  const organizationId = organization?.id ?? "";
  const queryClient = useQueryClient();
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ["dashboard", organizationId],
    queryFn: () => getDashboardData(organizationId),
    enabled: Boolean(organizationId),
  });
  const refreshTasks = useCallback(
    () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["dashboard", organizationId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["tasks", organizationId],
        }),
      ]),
    [queryClient, organizationId],
  );
  const today = useTaskNow(refreshTasks, "hour");

  const taskMutation = useMutation({
    mutationFn: (taskId: string) =>
      updateTaskStatus(organizationId, taskId, "completed"),
    onSuccess: () => {
      window.dispatchEvent(new Event("neka:task-completed"));
      return refreshTasks();
    },
  });
  const { isSuccess, reset } = taskMutation;
  useEffect(() => {
    if (!isSuccess) return;
    const timer = window.setTimeout(reset, 3200);
    return () => window.clearTimeout(timer);
  }, [isSuccess, reset]);
  const firstName = profileName?.trim().split(/\s+/)[0];

  return (
    <div className="insights">
      <section className="insights-welcome">
        <div>
          <h1>
            <svg
              width="25"
              height="25"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              aria-hidden="true"
            >
              {taskHour(today) >= 6 && taskHour(today) < 18 ? (
                <>
                  <circle cx="12" cy="12" r="4.7" />
                  <path d="M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.6 1.6M20 20l-1.6-1.6M4 20l1.6-1.6M20 4l-1.6 1.6" />
                </>
              ) : (
                <path d="M9 3a9.25 9.25 0 1 0 12 12A9.2 9.2 0 0 1 9 3ZM17 2v6m-3-3h6" />
              )}
            </svg>
            {getGreeting(today)}
            {firstName ? `, ${firstName}` : ""}
          </h1>
          <p>{dashboardDate.format(today)}</p>
        </div>
        <div className="insights-actions">
          <Link to="/tarefas">
            <Icon name="tasks" size={17} /> Abrir tarefas
          </Link>
          <Link to="/leads/novo">
            <Icon name="plus" size={17} /> Novo lead
          </Link>
        </div>
      </section>

      {isPending && (
        <section className="insights-metrics insights-loading" role="status">
          <p className="sr-only">Carregando painel…</p>
          {[0, 1, 2, 3].map((item) => (
            <div className="insights-metric" aria-hidden="true" key={item} />
          ))}
        </section>
      )}
      {isError && (
        <div className="panel empty-state" role="alert">
          <p>Não foi possível carregar o painel.</p>
          <button className="text-button" onClick={() => void refetch()}>
            Tentar novamente
          </button>
        </div>
      )}

      {data && !isError && (
        <>
          <DayFocus
            key={JSON.stringify([organizationId, taskToday(today)])}
            organizationId={organizationId}
            today={taskToday(today)}
            hour={taskHour(today)}
          />
          <section
            className="insights-metrics"
            aria-label="Resumo do escritório"
          >
            {data.stats.map((stat) => (
              <Link
                className={`insights-metric insights-${stat.icon}`}
                key={stat.label}
                to={statLinks[stat.icon]}
              >
                <div className="insights-metric-label">
                  <span>
                    <Icon name={stat.icon} size={17} />
                  </span>
                  {stat.label}
                  <Icon name="arrow" size={15} />
                </div>
                <strong>{stat.value}</strong>
                <span className="insights-metric-note">
                  {stat.foot.map((item) => item.text).join(" · ")}
                </span>
              </Link>
            ))}
          </section>
          <TaskInsights
            key={organizationId}
            organizationId={organizationId}
            today={taskToday(today)}
          />
          <section className="dashboard-grid">
            <article
              className="panel tasks-panel"
              aria-labelledby="dashboard-tasks-title"
            >
              <div className="panel-heading">
                <div>
                  <div className="panel-title-row">
                    <h2 id="dashboard-tasks-title">Suas tarefas</h2>
                    <span className="soft-badge" role="status">
                      {isSuccess ? (
                        <span className="task-confirmed">
                          <svg
                            width="14"
                            height="14"
                            viewBox="0 0 16 16"
                            aria-hidden="true"
                          >
                            <path
                              d="M2 8l4 4 8-9"
                              pathLength="1"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          </svg>{" "}
                          Tarefa concluída
                        </span>
                      ) : (
                        <>{data.tasks.length} em destaque</>
                      )}
                    </span>
                  </div>
                  <p>Atividades pendentes do escritório</p>
                </div>
                <Link className="text-button" to="/tarefas">
                  Ver todas <Icon name="arrow" size={15} />
                </Link>
              </div>
              {taskMutation.isError && (
                <p className="dashboard-task-error" role="alert">
                  Não foi possível concluir a tarefa. Tente novamente.
                </p>
              )}
              <div className="task-list">
                {data.tasks.map((task) => (
                  <div className="task-row" key={task.id}>
                    <button
                      className="task-check"
                      type="button"
                      aria-label={`Concluir: ${task.title}`}
                      aria-busy={
                        taskMutation.isPending &&
                        taskMutation.variables === task.id
                      }
                      disabled={taskMutation.isPending}
                      onClick={() => taskMutation.mutate(task.id)}
                    />
                    <div className="task-copy">
                      <strong>{task.title}</strong>
                      {task.person !== "Tarefa do escritório" && (
                        <span>{task.person}</span>
                      )}
                    </div>
                    <div className="task-time">
                      <Icon name="clock" size={14} />
                      {task.time}
                    </div>
                  </div>
                ))}
                {data.tasks.length === 0 && (
                  <p className="empty-state">
                    Nenhuma tarefa pendente. Seu escritório está em dia.
                  </p>
                )}
              </div>
              <Link className="add-task-button" to="/tarefas">
                <Icon name="plus" size={16} /> Acessar tarefas
              </Link>
            </article>
            <CalendarPanel today={today} />
          </section>

          <section className="panel leads-panel">
            <div className="panel-heading">
              <div>
                <div className="panel-title-row">
                  <h2>Leads recentes</h2>
                  <span className="new-count">
                    {data.leads.length === 1
                      ? "1 registro"
                      : data.leads.length + " registros"}
                  </span>
                </div>
                <p>Contatos cadastrados no escritório</p>
              </div>
              <Link className="text-button" to="/leads">
                Ver todos <Icon name="arrow" size={15} />
              </Link>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>NOME</th>
                    <th>ORIGEM</th>
                    <th>INTERESSE</th>
                    <th>STATUS</th>
                  </tr>
                </thead>
                <tbody>
                  {data.leads.map((lead) => (
                    <tr key={lead.id}>
                      <td data-label="Nome">
                        <div className="lead-person">
                          <span className={`person-avatar avatar-${lead.tone}`}>
                            {lead.initials}
                          </span>
                          <strong>{lead.name}</strong>
                        </div>
                      </td>
                      <td data-label="Origem">{lead.origin}</td>
                      <td data-label="Interesse">{lead.benefit}</td>
                      <td data-label="Status">
                        <span
                          className={`status-pill status-${statusClass(lead.status)}`}
                        >
                          <i />
                          {leadStatusLabels[lead.status] ?? lead.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.leads.length === 0 && (
                <p className="empty-state">
                  Seus leads recentes aparecerão aqui quando forem cadastrados.
                </p>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
