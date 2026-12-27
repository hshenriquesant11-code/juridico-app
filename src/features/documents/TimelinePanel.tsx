import { useState } from "react";
import { classify, signal, type chronology } from "./chronology";
import type { Pair } from "./dossier";
export function Chronology({
  data,
  quote,
  pairs,
}: {
  data: ReturnType<typeof chronology>;
  quote: (x: { source: number; page: number; text: string }) => React.ReactNode;
  pairs: Pair[];
}) {
  const [expanded, set] = useState(false),
    [limit, more] = useState(8),
    [search, find] = useState("");
  const rows = data.rows.filter((r) =>
    (r.day.split("-").reverse().join("/") + " " + r.topic + " " + r.text)
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  return (
    <details
      className="nd-row nd-time"
      onToggle={(e) => set(e.currentTarget.open)}
    >
      <summary>Linha do tempo · {data.rows.length} menções</summary>
      {expanded && (
        <>
          <p>
            Datas completas em ordem. Os temas são pistas do trecho próximo.
            Verifique se o evento ocorreu, foi negado ou ainda está previsto.
            Nenhum prazo é calculado.
          </p>
          {data.partial && (
            <p role="status">Recorte de até 300 datas por PDF.</p>
          )}
          <input
            type="search"
            aria-label="Filtrar cronologia"
            placeholder="Data, tema ou palavra"
            value={search}
            onChange={(e) => {
              find(e.target.value);
              more(8);
            }}
          />
          {!rows.length && (
            <p>
              Informação insuficiente · nenhuma data completa localizada neste
              recorte.
            </p>
          )}
          {rows.slice(0, limit).map((r, i) => (
            <article key={i}>
              <time dateTime={r.day}>
                {r.day.split("-").reverse().join("/")}
              </time>{" "}
              · {r.topic}
              <small>Identificado no documento</small>
              {quote(r)}
            </article>
          ))}
          {rows.length > limit && (
            <button type="button" onClick={() => more(limit + 8)}>
              Mostrar mais datas
            </button>
          )}
          {pairs.length > 0 && (
            <small>Confira também as relações entre arquivos abaixo.</small>
          )}
        </>
      )}
    </details>
  );
}
export function Relation({ link }: { link: Pair["items"][number] }) {
  const label = signal(link.kind);
  return (
    <div className="nd-relation">
      <strong data-alert={label === "Informação divergente"}>{label}</strong>
      <p>
        {classify(link.left)} × {classify(link.right)}
      </p>
      <small>
        Confira se os dois trechos tratam do mesmo fato e período. A associação
        por texto não comprova o fato.
      </small>
    </div>
  );
}
