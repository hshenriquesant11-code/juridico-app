import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { Icon } from "../../components/ui/Icon";
import {
  getDashboardData,
  updateTaskStatus,
} from "../../repositories/operationalRepository";
import { CalendarPanel } from "./CalendarPanel";

const dashboardDate = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "2-digit",
  month: "long",
  year: "numeric",
});

function getGreeting(date: Date) {
  const hour = date.getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

const statLinks = {
  leads: "/leads",
  clients: "/clientes",
  cases: "/casos",
  tasks: "/tarefas",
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
  const [today, setToday] = useState(() => new Date());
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
  useEffect(() => {
    function refresh() {
      setToday(new Date());
      void refreshTasks();
    }
    function onVisibilityChange() {
      if (document.visibilityState === "visible") refresh();
    }

    const midnight = new Date(today);
    midnight.setHours(24, 0, 0, 0);
    const timer = window.setTimeout(refresh, midnight.getTime() - Date.now());
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [today, refreshTasks]);

  const taskMutation = useMutation({
    mutationFn: (taskId: string) =>
      updateTaskStatus(organizationId, taskId, "completed"),
    onSuccess: refreshTasks,
  });
  const firstName = profileName?.trim().split(/\s+/)[0];

  return (
    <>
      <section className="welcome-row dashboard-welcome">
        <div>
          <div className="eyebrow">
            <Icon name="calendar" size={15} /> {dashboardDate.format(today)}
          </div>
          <h1>
            {getGreeting(today)}
            {firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="welcome-subtitle">
            Resumo atualizado de {organization?.name ?? "seu escritório"}.
          </p>
        </div>
        <div className="dashboard-actions">
          <Link className="dashboard-agenda" to="/tarefas">
            <Icon name="tasks" size={17} />
            Abrir tarefas
          </Link>
          <Link className="primary-button" to="/leads/novo">
            <Icon name="plus" size={17} /> Novo lead
          </Link>
        </div>
      </section>

      {isPending && (
        <section className="stats-grid dashboard-loading" role="status">
          <p className="sr-only">Carregando painel…</p>
          {[0, 1, 2, 3].map((item) => (
            <div className="stat-card" aria-hidden="true" key={item} />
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

      {data && (
        <>
          <section className="stats-grid" aria-label="Resumo do escritório">
            {data.stats.map((stat) => (
              <Link
                className="stat-card stat-card-link"
                key={stat.label}
                to={statLinks[stat.icon]}
              >
                <div className="stat-top">
                  <span className="stat-label">{stat.label}</span>
                  <span className={`stat-icon stat-icon-${stat.iconTone}`}>
                    <Icon name={stat.icon} />
                  </span>
                </div>
                <div className="stat-value">{stat.value}</div>
                <div className="stat-foot">
                  {stat.foot.map((item, index) => (
                    <span
                      key={`${item.text}-${index}`}
                      className={item.className}
                    >
                      {item.text}
                    </span>
                  ))}
                  <Icon name="chevron" size={14} />
                </div>
              </Link>
            ))}
          </section>

          <section className="dashboard-grid">
            <article className="panel tasks-panel">
              <div className="panel-heading">
                <div>
                  <div className="panel-title-row">
                    <h2>Suas tarefas</h2>
                    <span className="soft-badge">
                      {data.tasks.length} próximas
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
                    <div className={`person-avatar avatar-${task.tone}`}>
                      {task.initials}
                    </div>
                    <div className="task-copy">
                      <strong>{task.title}</strong>
                      <span>{task.person}</span>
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
                    {data.leads.length} registros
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
    </>
  );
}
