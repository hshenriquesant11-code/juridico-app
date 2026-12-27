import { useId, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Icon } from "../../components/ui/Icon";
import { getTasks } from "../../repositories/operationalRepository";
import { taskFilterPath } from "../workspace/taskFilters";
import {
  deadlineCurve,
  horizons,
  summarizeDeadlines,
  type Horizon,
} from "./insights";

type Summary = ReturnType<typeof summarizeDeadlines>;
const shortDay = (day: string) => day.slice(8) + "/" + day.slice(5, 7);
const countLabel = (count: number) =>
  count === 1 ? "1 tarefa" : count + " tarefas";

function Curve({ summary }: { summary: Summary }) {
  const { series, peak } = summary;
  const id = useId();
  const [selected, select] = useState<number>();
  const active = selected ?? peak;
  const point = series[active];
  const max = series[peak].count;
  const step = Math.max(1, Math.ceil(max / 4));
  const rows = Math.max(2, Math.ceil(max / step));
  const ceiling = rows * step;
  const path = deadlineCurve(
    series.map((item) => item.count),
    ceiling,
  );
  const x = (100 * active) / (series.length - 1);
  const y = 100 * (1 - point.count / ceiling);
  const labels = series.length === 7 ? 7 : 6;
  const value = shortDay(point.day) + " · " + countLabel(point.count);
  return (
    <>
      <div className="insights-chart">
        <svg aria-hidden="true" className="insights-curve">
          {Array.from({ length: rows + 1 }, (_, row) => {
            const top = `${(100 * row) / rows}%`;
            return (
              <g key={row}>
                <line x2="100%" y1={top} y2={top} className="insights-rule" />
                <text y={top} x="-9" dy=".35em" textAnchor="end">
                  {(rows - row) * step}
                </text>
              </g>
            );
          })}
          <svg
            viewBox="0 0 600 150"
            preserveAspectRatio="none"
            overflow="visible"
          >
            <defs>
              <linearGradient id={id} x2="0" y2="1">
                <stop stopColor="currentColor" stopOpacity=".42" />
                <stop offset="1" stopColor="currentColor" stopOpacity=".025" />
              </linearGradient>
            </defs>
            <path d={path + " L600 150 H0Z"} fill={`url(#${id})`} />
            <path
              d={path}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {Array.from({ length: labels }, (_, i) => {
            const index = Math.round(((series.length - 1) * i) / (labels - 1));
            return (
              <text
                key={index}
                x={`${(100 * index) / (series.length - 1)}%`}
                y="100%"
                dy="20"
                textAnchor="middle"
              >
                {index === 0 ? "Hoje" : shortDay(series[index].day)}
              </text>
            );
          })}
          <line
            x1={`${x}%`}
            x2={`${x}%`}
            y1={`${y}%`}
            y2="100%"
            stroke="currentColor"
            strokeDasharray="3 3"
          />
          <svg x={`${x}%`} y={`${y}%`} overflow="visible">
            <circle r="10" fill="currentColor" fillOpacity=".24" />
            <circle
              r="6"
              className="insights-guide"
              fill="currentColor"
              strokeWidth="2"
            />
            <g
              className="insights-tip"
              transform={`translate(${x < 30 ? 0 : x > 70 ? -116 : -58},-38)`}
            >
              <rect rx="8" width="116" height="26" />
              <text x="58" y="17" textAnchor="middle">
                {value}
              </text>
            </g>
          </svg>
        </svg>
        <input
          className="insights-range"
          type="range"
          min={0}
          max={series.length - 1}
          aria-label="Vencimentos por dia"
          aria-valuetext={value}
          value={active}
          onChange={(event) => select(event.currentTarget.valueAsNumber)}
          onPointerMove={(event) => {
            if (event.pointerType !== "mouse") return;
            const { left, width } = event.currentTarget.getBoundingClientRect();
            const ratio = Math.min(
              1,
              Math.max(0, (event.clientX - left) / width),
            );
            select(Math.round(ratio * (series.length - 1)));
          }}
        />
      </div>
      <div className="insights-chart-bottom">
        <span>
          <i /> Vencimentos por dia
        </span>
        <Link to={"/tarefas?dia=" + point.day}>
          Ver {shortDay(point.day)} <Icon name="arrow" size={14} />
        </Link>
      </div>
    </>
  );
}

function Breakdown({ summary }: { summary: Summary }) {
  const { distribution, total } = summary;
  const [active, setActive] = useState<number>();
  const selected = active === undefined ? undefined : distribution[active];
  const segments = distribution.filter((item) => item.count > 0).length;
  return (
    <article className="insights-breakdown">
      <h2>Tarefas abertas</h2>
      <p>Todos os vencimentos</p>
      <div className="insights-ring-row">
        <div className="insights-ring" aria-hidden="true">
          <svg viewBox="0 0 120 120">
            <circle cx="60" cy="60" r="51" />
            {distribution.map(({ count, filter }, index) => {
              if (!count) return null;
              const length = (100 * count) / total;
              const start =
                (100 *
                  distribution
                    .slice(0, index)
                    .reduce((sum, item) => sum + item.count, 0)) /
                total;
              const gap = segments === 1 ? 0 : Math.min(0.9, length * 0.1);
              return (
                <circle
                  key={filter}
                  cx="60"
                  cy="60"
                  r="51"
                  className={"insights-" + filter}
                  opacity={!selected || selected.filter === filter ? 1 : 0.35}
                  transform="rotate(-90 60 60)"
                  pathLength="100"
                  strokeDasharray={`${length - gap} 100`}
                  strokeDashoffset={-(start + gap / 2)}
                />
              );
            })}
          </svg>
          <div>
            <strong>{selected?.count ?? total}</strong>
            <span>{selected?.label ?? "Total"}</span>
          </div>
        </div>
        <div
          className="insights-legend"
          aria-label="Filtrar tarefas por vencimento"
          role="group"
        >
          {distribution.map(({ label, filter, count }, index) => (
            <Link
              to={taskFilterPath(filter)}
              key={filter}
              className={"insights-" + filter}
              aria-label={label + " " + count}
              onFocus={() => setActive(index)}
              onBlur={() => setActive(undefined)}
              onPointerEnter={() => setActive(index)}
              onPointerLeave={() => setActive(undefined)}
            >
              <i />
              {label}
              <strong>{count}</strong>
            </Link>
          ))}
        </div>
      </div>
      <Link
        className="insights-all"
        to={total ? taskFilterPath("pendentes") : "/tarefas"}
      >
        {total ? "Ver pendentes" : "Explorar tarefas"}{" "}
        <Icon name="arrow" size={14} />
      </Link>
    </article>
  );
}

export function TaskInsights({
  organizationId,
  today,
}: {
  organizationId: string;
  today: string;
}) {
  // A agenda já consulta a lista completa e controla a atualização e as
  // tentativas. Este observador só acompanha o cache daquele escritório.
  const query = useQuery({
    queryKey: ["tasks", organizationId],
    queryFn: () => getTasks(organizationId),
    enabled: false,
  });
  const [days, setDays] = useState<Horizon>(14);
  const summary = useMemo(
    () => summarizeDeadlines(query.data ?? [], today, days),
    [query.data, today, days],
  );
  if (query.isError)
    return (
      <p role="status" className="insights-status">
        Indicadores indisponíveis. Tente novamente na agenda.
      </p>
    );
  if (query.isPending)
    return (
      <p role="status" className="insights-status">
        Carregando vencimentos…
      </p>
    );
  return (
    <section className="insights-graphs" aria-label="Indicadores de tarefas">
      <article className="insights-schedule">
        <div className="insights-chart-header">
          <div>
            <h2>Vencimentos</h2>
            <p aria-live="polite">
              {summary.scheduled === 1
                ? "1 pendência"
                : summary.scheduled + " pendências"}{" "}
              · {shortDay(today)} a {shortDay(summary.series.at(-1)!.day)}
            </p>
          </div>
          <div
            role="group"
            aria-label="Período a partir de hoje"
            className="insights-period"
          >
            {horizons.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={n === days}
                onClick={() => setDays(n)}
              >
                {n} dias
              </button>
            ))}
          </div>
        </div>
        {summary.scheduled > 0 ? (
          <Curve key={today + days} summary={summary} />
        ) : (
          <div className="insights-no-data">
            <Icon name="calendar" size={25} />
            <strong>Sem pendências neste período</strong>
            {summary.total === 0 ? (
              <>
                <span>
                  Em Tarefas, agende um retorno com data de vencimento para
                  acompanhar a agenda do escritório.
                </span>
                <Link to="/tarefas">
                  Organizar tarefas <Icon name="arrow" size={15} />
                </Link>
              </>
            ) : summary.distribution[0].count > 0 ? (
              <>
                <span>Há tarefas com vencimento anterior a hoje.</span>
                <Link to={taskFilterPath("atrasadas")}>
                  Revisar atrasadas <Icon name="arrow" size={15} />
                </Link>
              </>
            ) : summary.distribution[3].count > 0 ? (
              <>
                <span>Defina uma data para incluir as tarefas na agenda.</span>
                <Link to={taskFilterPath("sem-data")}>
                  Ver tarefas sem data <Icon name="arrow" size={15} />
                </Link>
              </>
            ) : (
              <>
                <span>
                  As próximas tarefas vencem depois do período escolhido.
                </span>
                <Link to={taskFilterPath("futuras")}>
                  Ver tarefas futuras <Icon name="arrow" size={15} />
                </Link>
              </>
            )}
          </div>
        )}
      </article>
      <Breakdown summary={summary} />
    </section>
  );
}
