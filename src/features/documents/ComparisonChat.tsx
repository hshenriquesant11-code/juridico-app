import { useState } from "react";
import type { Report } from "./niaReader";
import { fold } from "./niaSummary";
import type { compare } from "./reviewText";
import { SourcePage } from "./SourcePage";
import { Action, type TaskOptions } from "./NiaTools";

type Changes = ReturnType<typeof compare>;
function find(question: string, changes: Changes) {
  const q = fold(question);
  const matches: RegExp[] = [];
  if (/\b(valor|valores|quanto|preco|pagamento|custo)\b/.test(q))
    matches.push(/r\$|\b(valor|valores|reais|preco|pagamento|custo)\b/);
  if (/\b(data|entrega|prazo|quando|vencimento)\b/.test(q))
    matches.push(
      /\b(datas?|entrega\w*|prazos?|vencimento|dias?|\d{1,2} de [a-z]+|\d{1,2}[/.-]\d{1,2})\b/,
    );
  if (/\b(revisao|revisoes|rodadas?)\b/.test(q))
    matches.push(/\b(revisao|revisoes|rodadas?)\b/);
  const terms = (q.match(/[a-z0-9]{3,}/g) ?? []).filter(
    (t) =>
      ![
        "mudou",
        "mudaram",
        "alteracoes",
        "diferencas",
        "entre",
        "quais",
        "qual",
        "nos",
        "das",
        "dos",
        "foi",
        "sobre",
        "que",
        "como",
        "houve",
      ].includes(t),
  );
  const rows: Changes = [];
  for (const row of changes) {
    const text = fold((row.before?.text ?? "") + " " + (row.after?.text ?? ""));
    if (
      matches.length
        ? matches.some((rx) => rx.test(text))
        : terms.length
          ? terms.every((t) => text.includes(t))
          : /mudou|mudaram|diferencas|alteracoes/.test(q)
    )
      rows.push(row);
    if (rows.length === 4) break;
  }
  return { question, rows: rows.slice(0, 3), more: rows.length === 4 };
}
export function ComparisonChat({
  changes,
  a,
  b,
  labels,
  options,
}: {
  changes: Changes;
  a: Report;
  b: Report;
  labels: string;
  options?: TaskOptions;
}) {
  const [turns, setTurns] = useState<ReturnType<typeof find>[]>([]);
  const [query, setQuery] = useState("");
  function ask(text: string) {
    if (!text.trim()) return;
    const turn = find(text.trim(), changes);
    setTurns((t) => [turn, ...t].slice(0, 4));
    setQuery("");
  }

  return (
    <section className="nd-pair-chat" aria-label="Conversa sobre a comparação">
      <h3>
        NIA · Apenas {labels[0]} e {labels[1]}
      </h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(query);
        }}
      >
        <label>
          Pesquisar nas diferenças
          <input
            placeholder="O que mudou na multa?"
            maxLength={180}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="nia-filters">
          <button type="submit" className="nd-primary" disabled={!query.trim()}>
            Perguntar sobre mudanças
          </button>
          {["Mudou o valor?", "E a entrega?", "Quantas revisões?"].map((q) => (
            <button type="button" key={q} onClick={() => ask(q)}>
              {q}
            </button>
          ))}
        </div>
      </form>
      <div aria-live="polite">
        {turns.map(({ question, rows, more }, i) => (
          <article key={i}>
            <strong>{question}</strong>
            {!rows.length ? (
              <p>
                Não encontrei esse assunto nas diferenças detectadas. Confira os
                PDFs originais.
              </p>
            ) : (
              <p>
                {more ? "Mostro os três primeiros resultados. " : ""}Confira os
                trechos relacionados antes de concluir.
              </p>
            )}
            {rows.map((row, j) => (
              <div key={j} className="nd-match">
                <small>{row.kind}</small>
                {[row.before, row.after].map(
                  (item, k) =>
                    item && (
                      <div key={k}>
                        <SourcePage
                          label={labels[k]}
                          report={k ? b : a}
                          page={item.page}
                        />
                        <p>“{item.text}”</p>
                      </div>
                    ),
                )}
              </div>
            ))}
          </article>
        ))}
      </div>
      {turns.length > 0 && (
        <button type="button" onClick={() => setTurns([])}>
          Limpar perguntas do par
        </button>
      )}
      {options && options.cases.length > 0 && (
        <Action
          options={options}
          item={{
            title: "Conferir as diferenças entre as duas versões",
          }}
          caption="Preparar tarefa"
        />
      )}
    </section>
  );
}
