import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buildMap, type ArgumentMap, type Point } from "./argumentMap";
import {
  draftRoute,
  generateDraft,
  type Route,
  type Material,
} from "./argumentDraft";
import type { Report } from "./niaReader";
import { pageTexts } from "./reviewText";
import { fold } from "./niaSummary";

export function Draft({ link, route }: { link: Material; route: Route }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const running = useRef<AbortController | null>(null);
  useLayoutEffect(
    () => () => {
      running.current?.abort();
      running.current = null;
    },
    [],
  );
  async function generate() {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setBusy(true);
    setError("");
    setText("");
    const timer = setTimeout(
      () => {
        controller.abort();
        if (running.current === controller) {
          running.current = null;
          setBusy(false);
          setError(
            "Tempo esgotado. Os trechos originais continuam disponíveis.",
          );
        }
      },
      route.download ? 600000 : 60000,
    );
    controller.signal.addEventListener("abort", () => clearTimeout(timer), {
      once: true,
    });
    try {
      const result = await generateDraft(link, route, controller.signal);
      if (!result) throw Error();
      if (!controller.signal.aborted) setText(result);
    } catch {
      if (!controller.signal.aborted)
        setError(
          "Não foi possível gerar uma síntese para revisão. Confira os trechos acima.",
        );
    } finally {
      clearTimeout(timer);
      if (running.current === controller) {
        running.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <div className="nia-draft">
      {text && (
        <div role="status">
          <strong>Rascunho de IA · confira nas fontes</strong>
          <p>{text}</p>
        </div>
      )}
      {error && (
        <p role="alert">
          {error}
          <span data-nia-recovery="" />
        </p>
      )}
      {busy ? (
        <button
          type="button"
          onClick={() => {
            running.current?.abort();
            running.current = null;
            setBusy(false);
          }}
        >
          Cancelar geração
        </button>
      ) : (
        <button type="button" onClick={generate}>
          {route.download && !text
            ? "Baixar modelo e gerar síntese"
            : text
              ? "Gerar novamente"
              : "Gerar síntese local"}
        </button>
      )}
      <small>
        {busy
          ? "Preparando a síntese no dispositivo…"
          : route.download && !text
            ? "O navegador poderá baixar vários GB. Use Wi-Fi. Só os trechos acima entram na análise local."
            : "Usa apenas os trechos acima. A IA local pode errar."}
        {route.language === "en" ? " Inclui tradução automática." : ""}
      </small>
    </div>
  );
}
function Source({
  point,
  report,
  label,
}: {
  point: Point;
  report: Report;
  label: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const raw = report.texts?.[point.page - 1];
  const page = expanded ? raw?.replace(/\s+/g, " ").trim() : "";
  const at = page?.indexOf(point.text) ?? -1;
  return (
    <div className="nia-source">
      <strong>
        {label} · pág. {point.page}
        {report.ocr?.includes(point.page) ? " · OCR" : ""}
      </strong>
      <div className="nia-labels">
        {[...point.roles, ...point.caveats].map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      {page && at >= 0 ? (
        <p>
          {at > 420 ? "…" : ""}
          {page.slice(Math.max(0, at - 420), at)}
          <mark>{point.text}</mark>
          {page.slice(at + point.text.length, at + point.text.length + 420)}
          {page.length > at + point.text.length + 420 ? "…" : ""}
        </p>
      ) : (
        <p>“{point.text}”</p>
      )}
      {raw && raw.length > point.text.length + 5 && (
        <button
          type="button"
          className="nia-context-toggle"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Recolher contexto" : "Ver contexto"}
        </button>
      )}
    </div>
  );
}
function Findings({
  map,
  a,
  b,
  scope,
  labels,
}: {
  map: ArgumentMap;
  a: Report;
  b?: Report;
  scope: string;
  labels: string;
}) {
  const [mode, setMode] = useState(
    map.links.length ? "Relações" : "Argumentos",
  );
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(6);
  const [route, setRoute] = useState<Route | null | undefined>(undefined);
  useEffect(() => {
    let active = true;
    if (map.links.length)
      void draftRoute().then((r) => {
        if (active) setRoute(r);
      });
    return () => {
      active = false;
    };
  }, [map]);
  const links = mode === "Relações";
  const unpaired = useMemo(() => {
    const matched = new Set(
      map.links.flatMap((link) => [link.left, link.right]),
    );
    return map.points.filter((point) => !matched.has(point));
  }, [map]);
  const candidates = mode === "Sem par" ? unpaired : map.points;
  const choices = useMemo(
    () =>
      Array.from(
        new Set(
          links
            ? map.links.map((l) => l.kind)
            : candidates.flatMap((p) => p.roles),
        ),
      ),
    [map, links, candidates],
  );
  const term = fold(search.trim());
  const rows = useMemo(() => {
    const all = links ? map.links : candidates;
    return all
      .map((item, id) => ({ item, id }))
      .filter(({ item }) => {
        if ("kind" in item)
          return (
            (!filter || item.kind === filter) &&
            (!term ||
              fold(
                item.left.text +
                  " " +
                  item.right.text +
                  " " +
                  item.shared.join(" "),
              ).includes(term))
          );
        return (
          (!filter || item.roles.some((r) => r === filter)) &&
          (!term || fold(item.text).includes(term))
        );
      });
  }, [map, links, filter, term, candidates]);
  const source = (p: Point) => (
    <Source
      point={p}
      label={labels[scope === "B" || p.doc === "B" ? 1 : 0]}
      report={p.doc === "B" ? b! : a}
    />
  );
  return (
    <section className="nia-map" aria-label="Mapa de argumentos">
      <h3>Mapa de argumentos</h3>
      <p>
        {b
          ? "O que aproxima ou distingue os dois textos?"
          : "Veja como as teses e as provas se conectam neste PDF."}{" "}
        A NIA sugere relações por termos, conceitos e referências. Confira quem
        fala e o contexto no original.
      </p>
      {map.separate ? (
        <p role="alert">
          Os PDFs citam números de processo distintos, sem coincidência. Separei
          os argumentos e suspendi o cruzamento. Confira os arquivos.
          <span data-nia-recovery="" />
        </p>
      ) : map.multiple ? (
        <p role="alert">
          Há mais de um número de processo no texto. Confirme o vínculo de cada
          trecho.
          <span data-nia-recovery="" />
        </p>
      ) : null}
      {map.omitted && (
        <p role="alert">
          Há frases longas. Só os primeiros 900 caracteres de cada uma entraram
          no mapa. Confira o contexto.
          <span data-nia-recovery="" />
        </p>
      )}
      {map.truncated && (
        <p role="alert">
          Leitura parcial. Limite de 1.600 trechos distintos por PDF. Divida os
          arquivos para ampliar a análise.
          <span data-nia-recovery="" />
        </p>
      )}
      {!map.points.length ? (
        <p>
          Não encontrei argumentos suficientes no texto lido. Verifique se o PDF
          precisa de OCR.
        </p>
      ) : (
        <>
          <div className="nia-filters">
            {[
              "Relações",
              "Argumentos",
              ...(b && !map.separate && unpaired.length ? ["Sem par"] : []),
            ].map((label, i) => (
              <button
                key={label}
                type="button"
                aria-pressed={mode === label}
                onClick={() => {
                  setMode(label);
                  setFilter("");
                  setLimit(6);
                }}
              >
                {i === 1 ? "Trechos" : label} ·{" "}
                {[map.links.length, map.points.length, unpaired.length][i]}
              </button>
            ))}
          </div>
          {mode === "Sem par" && (
            <p>
              Não encontrei relação entre estes trechos e os do outro PDF na
              seleção exibida. Isso não significa que falte uma resposta no
              processo.
            </p>
          )}
          <div className="nia-controls">
            <input
              type="search"
              aria-label="Buscar no mapa"
              placeholder="Buscar termo ou referência"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setLimit(6);
              }}
            />
            <select
              aria-label="Filtrar mapa"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setLimit(6);
              }}
            >
              <option value="">
                {links ? "Todas as relações" : "Todos os tipos"}
              </option>
              {choices.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          {links && map.limited && (
            <small>
              Seleção parcial por relevância, com até três relações por trecho
              de origem.
            </small>
          )}
          {links && route === null && (
            <small>
              Síntese generativa indisponível neste navegador. O mapa usa
              análise textual local.
            </small>
          )}
          {!rows.length && (
            <p>
              {term || filter
                ? "Nenhum resultado para este filtro."
                : "Sem base suficiente para ligar os trechos. A ausência de relação no mapa não exclui outras conexões."}
            </p>
          )}
          {rows.slice(0, limit).map(({ item, id }) =>
            "kind" in item ? (
              <article className="nia-link" key={"l" + id}>
                <h4>{item.kind}</h4>
                <small>Em comum · {item.shared.join(" · ")}</small>
                <div className="nia-pair">
                  {source(item.left)}
                  {source(item.right)}
                </div>
                <p className="nia-note">{item.prompt}</p>
                {route && <Draft link={item} route={route} />}
              </article>
            ) : (
              <article key={"p" + id}>{source(item)}</article>
            ),
          )}
          {rows.length > limit && (
            <button type="button" onClick={() => setLimit(limit + 6)}>
              Mostrar mais resultados
            </button>
          )}
        </>
      )}
    </section>
  );
}
export function ArgumentPanel({
  a,
  b,
  labels = "AB",
}: {
  a: Report;
  b?: Report;
  labels?: string;
}) {
  const [scope, setScope] = useState("AB");
  const current = b ? scope : "AB";
  return (
    <>
      {b && (
        <label>
          Onde procurar relações
          <select value={current} onChange={(e) => setScope(e.target.value)}>
            <option value="AB">
              Entre {labels[0]} e {labels[1]}
            </option>
            <option value="A">Dentro do PDF {labels[0]}</option>
            <option value="B">Dentro do PDF {labels[1]}</option>
          </select>
        </label>
      )}
      <Analysis
        key={current}
        scope={current}
        labels={labels}
        a={current === "B" && b ? b : a}
        b={current === "AB" ? b : undefined}
      />
    </>
  );
}
function Analysis({
  a,
  b,
  scope,
  labels,
}: {
  a: Report;
  b?: Report;
  scope: string;
  labels: string;
}) {
  const [result, setResult] = useState<{
    a: Report;
    b?: Report;
    map?: ArgumentMap;
  }>();
  useEffect(() => {
    let active = true;
    let worker: Worker | undefined;
    const done = (map?: ArgumentMap) => {
      if (active) setResult({ a, b, map });
      worker?.terminate();
    };
    const start = setTimeout(() => {
      const first = pageTexts(a),
        second = b ? pageTexts(b) : undefined;
      try {
        if (typeof Worker === "undefined") {
          done(buildMap(first, second));
          return;
        }
        worker = new Worker(new URL("./argumentWorker.ts", import.meta.url), {
          type: "module",
        });
        worker.onmessage = (evt: MessageEvent<ArgumentMap>) => done(evt.data);
        worker.onerror = () => done();
        worker.postMessage({ a: first, b: second });
      } catch {
        done();
      }
    }, 0);
    return () => {
      active = false;
      clearTimeout(start);
      worker?.terminate();
    };
  }, [a, b]);
  if (!result || result.a !== a || result.b !== b)
    return <p role="status">Relacionando argumentos…</p>;
  if (!result.map)
    return (
      <p role="alert">
        Não foi possível criar o mapa. Tente novamente com PDFs menores.
        <span data-nia-recovery="" />
      </p>
    );
  return (
    <Findings map={result.map} a={a} b={b} scope={scope} labels={labels} />
  );
}
