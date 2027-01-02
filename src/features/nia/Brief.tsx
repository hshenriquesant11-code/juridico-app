import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useSections } from "../../app/providers/useSections";
import { getTasks } from "../../repositories/operationalRepository";
import { usePendingNotices } from "../djen/usePendingNotices";
import { FeeReminder } from "../finance/FeeReminder";
import {
  type TaskFilter,
  filterTasks,
  taskFilterPath,
  taskFilterLabels,
  taskWeek,
  taskTimeZone,
} from "../workspace/taskFilters";

const daily: TaskFilter[] = ["atrasadas", "hoje", "sem-data"];
const weekly: TaskFilter[] = ["semana", "concluidas-semana", "proximas"];
function stamp(time: number) {
  return new Date(time).toLocaleTimeString("pt-BR", {
    timeZone: taskTimeZone,
    hour: "2-digit",
    minute: "2-digit",
  });
}
function civil(day: string) {
  return day.split("-").reverse().join("/");
}
function NoticeSummary() {
  const query = usePendingNotices();
  if (query.isPending) return <p>Consultando intimações…</p>;
  if (query.isError || query.data === null)
    return (
      <p>
        Não consegui atualizar as intimações.{" "}
        <button type="button" onClick={() => void query.refetch()}>
          Tentar novamente
        </button>
      </p>
    );
  return (
    <Link className="nia-source" to="/intimacoes?filtro=pendentes">
      <span>
        Intimações por conferir <small>· {stamp(query.dataUpdatedAt)}</small>
      </span>
      <b>{query.data}</b>
    </Link>
  );
}
function Agenda({
  org,
  week,
  today,
}: {
  org: string;
  week: boolean;
  today: string;
}) {
  const tasks = useQuery({
    queryKey: ["tasks", org],
    queryFn: async ({ signal }) => {
      const rows = await getTasks(org);
      signal.throwIfAborted();
      if (rows.some((row) => row.organization_id !== org))
        throw Error("Agenda indisponível");
      return rows;
    },
    retry: false,
    refetchOnWindowFocus: "always",
    refetchInterval: 120000,
  });
  if (tasks.isPending) return <p>Consultando sua agenda…</p>;
  if (tasks.isError || tasks.data.some((row) => row.organization_id !== org))
    return (
      <p>
        Não consegui atualizar a agenda.{" "}
        <button type="button" onClick={() => void tasks.refetch()}>
          Tentar novamente
        </button>
      </p>
    );
  const metrics = (week ? weekly : daily).map((key) => ({
    key,
    count: filterTasks(tasks.data, key, today).length,
  }));
  const first = metrics.find(
    (m) => m.count > 0 && m.key !== "concluidas-semana",
  );
  const rank = { high: 0, medium: 1, low: 2 };
  const next =
    first &&
    filterTasks(tasks.data, first.key, today).sort(
      (a, b) =>
        (a.due_date ?? "").localeCompare(b.due_date ?? "") ||
        rank[a.priority] - rank[b.priority],
    )[0];
  return (
    <>
      {first && next && (
        <p className="nia-priority">
          Primeiro, confira{" "}
          <Link
            to={
              next.id
                ? "/tarefas?tarefa=" + encodeURIComponent(next.id)
                : taskFilterPath(first.key)
            }
          >
            {next.title}
          </Link>
          {next.due_date && " · " + civil(next.due_date)}
        </p>
      )}
      <div className="nia-counts">
        {metrics.map(({ key, count }) => (
          <Link key={key} to={taskFilterPath(key)}>
            <b>{count}</b>
            <span>{taskFilterLabels[key]}</span>
          </Link>
        ))}
      </div>
      {!week && first?.key === "atrasadas" && (
        <p>
          Há tarefas em atraso.{" "}
          <Link to={taskFilterPath("atrasadas")}>Revisar pendências</Link>
        </p>
      )}
      <p className="nia-time">
        Agenda de tarefas ·{" "}
        {tasks.isFetching
          ? "Atualizando…"
          : "Atualizada às " + stamp(tasks.dataUpdatedAt)}{" "}
        · Brasília
      </p>
      {week && (
        <p>
          O período considera o vencimento de cada tarefa. O histórico não
          informa a data da conclusão.
        </p>
      )}
    </>
  );
}

export function Brief({
  org,
  today,
  week,
}: {
  org: string;
  today: string;
  week: boolean;
}) {
  const { can, manager } = useSections();
  const dates = taskWeek(today);
  return (
    <div className="nia-brief">
      <h2>
        {week
          ? "Semana de " + civil(dates.start) + " a " + civil(dates.end)
          : "Hoje, " + civil(today)}
      </h2>
      {can("tarefas") && <Agenda org={org} today={today} week={week} />}
      {can("intimacoes") && <NoticeSummary />}
      {manager && can("financeiro") && (
        <FeeReminder month={today.slice(0, 7)} />
      )}
      {!can("tarefas") && !can("intimacoes") && !manager && (
        <p>
          Não há um resumo disponível para suas seções. Você pode consultar a
          ajuda.
        </p>
      )}
    </div>
  );
}
