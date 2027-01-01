import { useState } from "react";

const stages = [
  "Convidado",
  "Primeira comparação",
  "Voltou a comparar",
  "Contratou",
];
const prompts = [
  "O que faltou para testar os dois PDFs?",
  "Quando chegou outra versão, como você conferiu as mudanças?",
  "O que falta para decidir pela assinatura?",
  "O que ficou mais fácil na rotina?",
];
type Entry = { code: string; stage: number; reviewed: boolean };
function load(key: string): Entry[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(rows)
      ? rows.filter(
          (e) =>
            e &&
            typeof e.code === "string" &&
            /^E[0-9]{2,4}$/.test(e.code) &&
            Number.isInteger(e.stage) &&
            stages[e.stage] &&
            typeof e.reviewed === "boolean",
        )
      : [];
  } catch {
    return [];
  }
}
export function FounderPilot({ scope }: { scope: string }) {
  const key = "neka:piloto:v1:" + scope;
  const [rows, set] = useState(() => load(key));
  const [filter, select] = useState(-1);
  const [pending, toggle] = useState(false);
  const [notice, notify] = useState("");
  function save(next: Entry[]) {
    set(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      notify("Salvo neste navegador.");
    } catch {
      notify("Armazenamento indisponível. Exporte antes de sair.");
    }
  }
  const list = rows.filter(
    (e) => (filter < 0 || e.stage === filter) && (!pending || !e.reviewed),
  );
  function change(code: string, patch: Partial<Entry>) {
    save(rows.map((r) => (r.code === code ? { ...r, ...patch } : r)));
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob(
        [
          "\uFEFFCódigo;Etapa informada;Revisado\r\n" +
            list
              .map((e) =>
                [e.code, stages[e.stage], e.reviewed ? "Sim" : "Não"].join(";"),
              )
              .join("\r\n"),
        ],
        { type: "text/csv;charset=utf-8" },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "neka-piloto.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  return (
    <div className="pilot">
      <h3>Acompanhamento do piloto</h3>
      <p>
        Marque a última etapa confirmada na conversa com cada escritório. Estes
        códigos ficam só neste navegador. Não coletamos os PDFs nem medimos o
        uso individual aqui.
      </p>
      <div className="acq-links">
        {["Todos", ...stages].map((name, i) => (
          <button
            type="button"
            key={name}
            aria-pressed={filter === i - 1}
            onClick={() => select(i - 1)}
          >
            {name} · {rows.filter((r) => !i || r.stage === i - 1).length}
          </button>
        ))}
      </div>
      <div className="acq-toolbar">
        <label className="pilot-check">
          <input
            type="checkbox"
            checked={pending}
            onChange={(e) => toggle(e.target.checked)}
          />
          Só pendentes
        </label>
        <div className="acq-links">
          <button
            type="button"
            disabled={rows.length >= 9999}
            onClick={() => {
              const code = "E" + String(rows.length + 1).padStart(2, "0");
              save([...rows, { code, stage: 0, reviewed: false }]);
              select(-1);
              toggle(false);
            }}
          >
            + Adicionar escritório
          </button>
          <button type="button" disabled={!list.length} onClick={download}>
            Exportar seleção CSV
          </button>
        </div>
      </div>
      <span role="status">{notice}</span>
      {!list.length && (
        <p>
          {rows.length
            ? "Nenhum escritório neste filtro."
            : "Adicione o primeiro escritório para gerar o código E01."}
        </p>
      )}
      {list.map((e) => (
        <div className="pilot-row" key={e.code}>
          <b>{e.code}</b>
          <select
            aria-label={"Etapa de " + e.code}
            value={e.stage}
            onChange={(ev) =>
              change(e.code, {
                stage: Number(ev.target.value),
                reviewed: false,
              })
            }
          >
            {stages.map((s, i) => (
              <option key={s} value={i}>
                {s}
              </option>
            ))}
          </select>
          <span>{prompts[e.stage]}</span>
          <label className="pilot-check">
            <input
              aria-label={"Revisado " + e.code}
              type="checkbox"
              checked={e.reviewed}
              onChange={(ev) => change(e.code, { reviewed: ev.target.checked })}
            />
            Revisado
          </label>
        </div>
      ))}
    </div>
  );
}
