import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { Sparkline } from "../../components/data-display/Sparkline";
import { Icon } from "../../components/ui/Icon";
import {
  getDashboardData,
  updateTaskStatus,
} from "../../repositories/operationalRepository";
import { CalendarPanel } from "./CalendarPanel";

const todayLabel = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long",
  day: "2-digit",
  month: "long",
  year: "numeric",
})
  .format(new Date())
  .toLocaleUpperCase("pt-BR");

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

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
  const taskMutation = useMutation({
    mutationFn: (taskId: string) =>
      updateTaskStatus(organizationId, taskId, "completed"),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["dashboard", organizationId],
        }),
        queryClient.invalidateQueries({
          queryKey: ["tasks", organizationId],
        }),
      ]);
    },
  });
  const displayName = profileName?.split(/\s+/)[0] || "bem-vindo";

  return (
    <>
      <section className="welcome-row">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-dot" /> {todayLabel}
          </div>
          <h1>
            {getGreeting()}, {displayName} <span className="wave">✳</span>
          </h1>
          <p className="welcome-subtitle">
            Resumo atualizado de {organization?.name ?? "seu escritório"}.
          </p>
        </div>
        <Link className="primary-button" to="/leads/novo">
          <Icon name="plus" size={17} /> Novo lead
        </Link>
      </section>

      {isPending && <p role="status">Carregando painel…</p>}
      {isError && (
        <div role="alert">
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
              <article className="stat-card" key={stat.label}>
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
                </div>
                <Sparkline tone={stat.sparkTone} />
              </article>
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
              <div className="task-list">
                {data.tasks.map((task) => (
                  <div className="task-row" key={task.id}>
                    <button
                      className="task-check"
                      aria-label={`Concluir: ${task.title}`}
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
            <CalendarPanel />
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
                      <td>
                        <div className="lead-person">
                          <span className={`person-avatar avatar-${lead.tone}`}>
                            {lead.initials}
                          </span>
                          <strong>{lead.name}</strong>
                        </div>
                      </td>
                      <td>{lead.origin}</td>
                      <td>{lead.benefit}</td>
                      <td>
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
