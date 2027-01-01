import {
  memo,
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useOutletContext } from "react-router-dom";
import { Icon } from "../../components/ui/Icon";
import type { TaskRecord } from "../../repositories/operationalRepository";
import { taskFilterPath } from "../workspace/taskFilters";
import { Arcades } from "./Arcades";

const DayScene = memo(Arcades);
const topics = {
  atrasadas: "Atrasos",
  hoje: "Hoje",
  intimacoes: "Intimações",
  "sem-data": "Sem data",
  futuras: "Próximas",
} as const;

type Access = { canAnalyzeDocuments: boolean; noticeOwner?: string };
type Focus = {
  key: keyof typeof topics | "pendentes" | "documentos";
  title: string;
  detail: string;
  href: string;
  action: string;
};
const pdf = "/documentos#nia-documentos";
const priority = { high: 0, medium: 1, low: 2 };
type Queue = { count: number; first?: TaskRecord };
function focusQueue(
  tasks: TaskRecord[],
  org: string,
  today: string,
  notices: number,
) {
  const groups: Record<"atrasadas" | "hoje" | "sem-data" | "futuras", Queue> = {
    atrasadas: { count: 0 },
    hoje: { count: 0 },
    "sem-data": { count: 0 },
    futuras: { count: 0 },
  };
  // A prioridade foi definida pelo escritório. Datas são os vencimentos
  // cadastrados, sem inferir o prazo processual a partir de uma publicação.
  for (const task of tasks) {
    if (
      task.organization_id !== org ||
      (task.status !== "pending" && task.status !== "in_progress")
    )
      continue;
    const due = task.due_date;
    const group =
      groups[
        !due
          ? "sem-data"
          : due < today
            ? "atrasadas"
            : due === today
              ? "hoje"
              : "futuras"
      ];
    group.count++;
    const first = group.first;
    if (
      !first ||
      (due ?? "") < (first.due_date ?? "") ||
      (due === first.due_date &&
        priority[task.priority] < priority[first.priority])
    )
      group.first = task;
  }
  const queue: (Focus & { key: keyof typeof topics })[] = [];
  function add(
    key: keyof typeof groups,
    one: string,
    many: string,
    action: string,
  ) {
    const { first, count } = groups[key];
    if (!first) return;
    const due = first.due_date?.split("-").reverse().join("/");
    queue.push({
      key,
      title: count === 1 ? one : count + " " + many,
      detail: [
        due,
        first.priority === "high" ? "Alta prioridade" : null,
        first.title,
      ]
        .filter(Boolean)
        .join(" · "),
      href: taskFilterPath(key),
      action,
    });
  }
  add(
    "atrasadas",
    "1 tarefa em atraso",
    "tarefas em atraso",
    "Revisar atrasos",
  );
  add(
    "hoje",
    "1 tarefa vence hoje",
    "tarefas vencem hoje",
    "Ver tarefas de hoje",
  );
  if (notices > 0)
    queue.push({
      key: "intimacoes",
      title:
        notices === 1
          ? "1 intimação por conferir"
          : notices + " intimações por conferir",
      detail: "Confira o teor das publicações antes de registrar os prazos.",
      action: "Abrir intimações",
      href: "/intimacoes",
    });
  add(
    "sem-data",
    "1 tarefa sem data",
    "tarefas sem data",
    "Ver tarefas sem prazo",
  );
  add(
    "futuras",
    "1 tarefa agendada",
    "tarefas agendadas",
    "Ver próximas tarefas",
  );
  return queue;
}

interface Props {
  today: string;
  hour: number;
  organizationId: string;
}
export function DayFocus({ today, hour, organizationId }: Props) {
  const access = useOutletContext<Access | null>();
  // A agenda e o contador na navegação já atualizam estes dados. Este
  // observador não agenda consultas adicionais nem lê contagens sem acesso.
  const client = useQueryClient();
  const subscribe = useCallback(
    (notify: () => void) => client.getQueryCache().subscribe(notify),
    [client],
  );
  const tasks = useSyncExternalStore(subscribe, () =>
    client.getQueryState<TaskRecord[]>(["tasks", organizationId]),
  );
  const notices = useSyncExternalStore(subscribe, () =>
    access?.noticeOwner
      ? client.getQueryState<number | null>([
          "djen",
          organizationId,
          access.noticeOwner,
          "pending",
        ])
      : undefined,
  );
  const count = notices?.status === "success" ? (notices.data ?? 0) : 0;
  const queue = useMemo(
    () =>
      focusQueue(
        tasks?.status === "success" ? (tasks.data ?? []) : [],
        organizationId,
        today,
        count,
      ),
    [tasks, organizationId, today, count],
  );
  const [choice, choose] = useState<Focus["key"]>();
  const canRead = access?.canAnalyzeDocuments === true;
  const index = Math.max(
    0,
    queue.findIndex((g) => g.key === choice),
  );
  const focus: Focus =
    queue[index] ??
    (canRead
      ? {
          key: "documentos",
          title: "Recebeu uma nova versão?",
          detail:
            "Selecione duas minutas em PDF e confira o que mudou na página de origem.",
          action: "Analisar PDF com a NIA",
          href: pdf,
        }
      : {
          key: "pendentes",
          title: "Planeje o dia do escritório",
          detail:
            "Registre o próximo compromisso e escolha uma data para acompanhá-lo aqui.",
          action: "Ir para tarefas",
          href: "/tarefas",
        });
  const tasksFailed = tasks?.status === "error";
  const noticesFailed =
    notices?.status === "error" ||
    (notices?.status === "success" && notices.data === null);
  const warning =
    tasksFailed || noticesFailed ? (
      <div role="alert" className="day-loading">
        Não foi possível atualizar{" "}
        {tasksFailed && noticesFailed
          ? "as tarefas e as intimações"
          : tasksFailed
            ? "as tarefas"
            : "as intimações"}
        .{" "}
        <button
          type="button"
          className="text-button"
          disabled={
            tasks?.fetchStatus === "fetching" ||
            notices?.fetchStatus === "fetching"
          }
          onClick={() => {
            if (tasksFailed)
              void client.refetchQueries({
                queryKey: ["tasks", organizationId],
                exact: true,
              });
            if (noticesFailed && access?.noticeOwner)
              void client.refetchQueries({
                queryKey: [
                  "djen",
                  organizationId,
                  access.noticeOwner,
                  "pending",
                ],
                exact: true,
              });
          }}
        >
          Tentar novamente
        </button>
      </div>
    ) : null;
  if (!queue.length && warning) return warning;
  if (
    !tasks ||
    tasks.status === "pending" ||
    (!queue.length && notices?.status === "pending")
  )
    return (
      <div className="day-loading" role="status">
        Organizando as tarefas…
      </div>
    );
  return (
    <section
      className="day-focus"
      aria-label="Próxima ação do escritório"
      data-sky={
        hour < 6 || hour >= 18 ? "night" : hour < 12 ? "morning" : "afternoon"
      }
    >
      <DayScene />
      {warning}
      <div className="day-content">
        <div className="day-line">
          <span>{queue.length ? "Próxima ação" : "Por onde começar"}</span>
          {queue.length > 1 && (
            <div role="group" aria-label="Percorrer prioridades">
              <button
                type="button"
                aria-label="Prioridade anterior"
                onClick={() =>
                  choose(queue[(index + queue.length - 1) % queue.length].key)
                }
              >
                <Icon name="chevron" size={14} />
              </button>
              <span>
                {index + 1} / {queue.length}
              </span>
              <button
                type="button"
                aria-label="Próxima prioridade"
                onClick={() => choose(queue[(index + 1) % queue.length].key)}
              >
                <Icon name="chevron" size={14} />
              </button>
            </div>
          )}
        </div>
        <div aria-live="polite" aria-atomic="true">
          <h2 key={focus.key}>{focus.title}</h2>
          <p key={"detail-" + focus.key} title={focus.detail}>
            {focus.detail}
          </p>
        </div>
        <div className="day-links">
          <Link to={focus.href}>
            {focus.action}
            <Icon name="arrow" size={17} />
          </Link>
          {canRead && focus.key !== "documentos" && (
            <Link to={pdf}>
              <Icon name="documents" size={17} /> Analisar intimação
            </Link>
          )}
        </div>
      </div>
      {queue.length > 1 && (
        <div
          role="group"
          className="day-topics"
          aria-label="Escolher prioridade"
        >
          {queue.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-label={topics[item.key] + " · " + item.title}
              aria-pressed={item.key === focus.key}
              onClick={() => choose(item.key)}
            >
              <span aria-hidden="true" />
              {topics[item.key]}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
