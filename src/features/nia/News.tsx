import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useSections } from "../../app/providers/useSections";
import { Icon } from "../../components/ui/Icon";
import { releases, type Release } from "./releases";
import type { useNews } from "./useNews";

const dateFormat = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "long",
  timeZone: "UTC",
});
type NewsState = ReturnType<typeof useNews>;

export function NewsTeaser({
  open,
  defer,
}: {
  open: () => void;
  defer: () => void;
}) {
  return (
    <div className="nia-teaser">
      <span>
        <Icon name="bell" size={16} /> Novidade
      </span>
      <strong>{releases[0].teaser}</strong>
      <div>
        <button type="button" onClick={open}>
          Conhecer as novidades
        </button>
        <button type="button" onClick={defer}>
          Ver depois
        </button>
      </div>
    </div>
  );
}

export function News({
  news,
  selected,
  select,
  back,
  summary,
  guides,
}: {
  news: NewsState;
  selected: Release;
  select: (id: Release) => void;
  back: () => void;
  summary: () => void;
  guides: ReactNode;
}) {
  const { can, manager } = useSections();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus();
  }, [selected]);
  const allowed = ({ section }: { section?: string }) =>
    !section || can(section);
  const items = releases.filter(allowed);
  const item = items.find((entry) => entry.id === selected) ?? items[0];
  if (!item) return null;
  const notes = item.notes.filter(allowed);
  const hasSummary =
    can("tarefas") || can("intimacoes") || (manager && can("financeiro"));
  return (
    <section className="nia-news" aria-label="Novidades da NEKA">
      <h2 ref={title} tabIndex={-1}>
        Central de Novidades
      </h2>
      <article aria-live="polite">
        <time dateTime={item.date}>
          {dateFormat.format(new Date(item.date))}
        </time>
        <h3>{item.title}</h3>
        <p>{item.intro}</p>
        {notes.length > 0 && (
          <ul>
            {notes.map((note) => (
              <li key={note.text}>{note.text}</li>
            ))}
          </ul>
        )}
        <div className="nia-actions">
          {item.id === "neka-2027-01-02" && (
            <Link to="/configuracoes?aba=seguranca" onClick={back}>
              Revisar acessos
            </Link>
          )}
          {hasSummary && (
            <button type="button" onClick={summary}>
              Ver resumo de hoje
            </button>
          )}
          {item.guides && guides}
        </div>
      </article>
      {news.error(selected) && (
        <p className="nia-sync" role="status">
          Não consegui sincronizar a leitura.
          <button
            type="button"
            disabled={news.syncing(selected)}
            onClick={() => void news.retry(selected)}
          >
            Tentar novamente
          </button>
        </p>
      )}
      {items.length > 1 && (
        <div className="nia-history">
          <span>Histórico</span>
          {items
            .filter((entry) => entry.id !== item.id)
            .map((entry) => (
              <button
                type="button"
                key={entry.id}
                onClick={() => select(entry.id)}
              >
                {entry.title}
                <small>{dateFormat.format(new Date(entry.date))}</small>
                {news.read(entry.id) && <small>Lida</small>}
                <Icon name="chevron" size={14} />
              </button>
            ))}
        </div>
      )}
      <button type="button" onClick={back}>
        Voltar
      </button>
    </section>
  );
}
