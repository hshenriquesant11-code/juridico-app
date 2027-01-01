import { FounderPilot } from "./FounderPilot";
import { useState } from "react";
import "./conversions.css";

const channels: Record<string, string> = {
  instagram_bio: "Instagram · bio",
  instagram_stories: "Instagram · Stories",
  instagram_direct: "Instagram · Direct",
  instagram: "Instagram",
  whatsapp: "WhatsApp",
  facebook: "Facebook",
  google: "Google",
  direto: "Acesso direto",
  outros: "Outros sites",
  sem_atribuicao: "Sem atribuição",
};
const stages = [
  ["visitas", "Aberturas da página"],
  ["demonstracoes", "Interações com a demonstração"],
  ["cliques_cadastro", "Cliques para cadastrar"],
  ["cadastros", "Contas criadas"],
  ["confirmados", "Contas confirmadas"],
  ["escritorios_criados", "Titulares com escritório"],
  ["testes_ativados", "Testes ativados"],
  ["primeiro_uso", "Primeiro uso"],
  ["primeira_tarefa", "Primeira tarefa"],
  ["assinaturas_pagas", "Assinaturas pagas"],
  ["testes_convertidos", "Testes que viraram assinatura"],
] as const;
type Stage = (typeof stages)[number][0];
export type FunnelDay = { dia: string; origem: string } & Record<Stage, number>;
const shortDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Sao_Paulo",
});
const links = ["bio", "stories", "direct", "whatsapp"].map((k) => ({
  label: channels[k === "whatsapp" ? k : "instagram_" + k],
  url:
    "https://nekajuridico.com.br/?utm_source=" +
    (k === "whatsapp" ? "whatsapp" : "instagram&utm_content=" + k),
}));
export function Conversions({
  slots,
  scope,
  data,
  refresh,
  busy,
}: {
  slots?: number | null;
  scope?: string;
  data: FunnelDay[];
  refresh: () => void;
  busy: boolean;
}) {
  const [period, setPeriod] = useState(7);
  const [source, setSource] = useState("");
  const [copied, setCopied] = useState("");
  const [fallback, setFallback] = useState("");
  const [opened] = useState(() => Date.now());
  const from = shortDate.format(new Date(opened - (period - 1) * 86400000));
  const rows = data.filter(
    (r) => r.dia >= from && (!source || r.origem === source),
  );
  const count = (step: Stage, records = rows) =>
    records.reduce((s, r) => s + r[step], 0);
  const attributed = rows.filter((r) => r.origem !== "sem_atribuicao");
  const rate = count("cliques_cadastro")
    ? (
        count("confirmados", attributed) / count("cliques_cadastro")
      ).toLocaleString("pt-BR", { style: "percent", maximumFractionDigits: 1 })
    : "—";
  async function copy(label: string, url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(label);
      setFallback("");
    } catch {
      setCopied("");
      setFallback(url);
    }
  }
  return (
    <article className="panel acquisition">
      <div className="acq-toolbar">
        <div>
          <span className="eyebrow">Painel do fundador</span>
          <h2>Conversões da NEKA</h2>
          <p>Por data de entrada · horário de Brasília</p>
        </div>
        <button
          type="button"
          className="text-button"
          disabled={busy}
          onClick={refresh}
        >
          {busy ? "Atualizando…" : "Atualizar"}
        </button>
      </div>
      {slots != null && (
        <p>Plano Fundador · {slots} de 20 vagas disponíveis agora</p>
      )}
      <div className="acq-filters">
        <label>
          Período
          <select
            value={period}
            onChange={(e) => setPeriod(Number(e.target.value))}
          >
            {[1, 7, 30, 90].map((n) => (
              <option key={n} value={n}>
                {n === 1 ? "Hoje" : "Últimos " + n + " dias"}
              </option>
            ))}
          </select>
        </label>
        <label>
          Origem
          <select value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Todas as origens</option>
            {Object.entries(channels).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="acq-priority">
        <strong>
          {!count("cadastros")
            ? "Aquisição"
            : count("escritorios_criados") > count("primeiro_uso")
              ? "Ativação"
              : "Conversão"}
        </strong>
        <p>
          {!count("cadastros")
            ? count("cliques_cadastro")
              ? "Houve cliques, mas nenhum cadastro neste período. Confira o caminho até a criação da conta."
              : "Compartilhe um link do canal e acompanhe as primeiras visitas."
            : count("escritorios_criados") > count("primeiro_uso")
              ? "Há titulares sem primeiro uso registrado. Ofereça ajuda para a primeira tarefa."
              : "Compare os testes ativados com as contratações confirmadas."}
        </p>
      </div>
      <div className="acq-stats">
        {stages.map(([step, label]) => (
          <div key={step}>
            <span>{label}</span>
            <strong>{count(step).toLocaleString("pt-BR")}</strong>
          </div>
        ))}
      </div>
      <p className="acq-rate">
        {count("cliques_cadastro") ? (
          <>
            <strong>{rate}</strong> dos cliques resultaram em conta confirmada
            com origem vinculada ({count("confirmados", attributed)} de{" "}
            {count("cliques_cadastro")}).
          </>
        ) : (
          "Sem cliques para calcular a conversão neste recorte."
        )}
      </p>
      <details>
        <summary>Como interpretar os números</summary>
        <p>
          Cada carregamento visível do site é uma abertura. Interações e cliques
          contam uma vez por abertura. O painel pode divergir da Cloudflare.
          Contas internas ficam fora das conversões.
        </p>
        <p>
          A origem só acompanha a conta com autorização na criação. A
          confirmação deve ocorrer no mesmo navegador. Contas sem vínculo entram
          na data do cadastro. As demais usam a data da visita, mesmo se a venda
          acontecer depois.
        </p>
        <p>
          Primeiro uso indica que o escritório criou um contato, cliente, caso
          ou tarefa, publicou um documento, cadastrou um acompanhamento ou fez
          um lançamento. O teste é opcional. Pagamentos confirmados contam uma
          vez por titular, sem somar parcelas. Um teste convertido indica
          pagamento no mesmo escritório após o início do teste, inclusive
          durante os sete dias.
        </p>
      </details>
      {scope && <FounderPilot key={scope} scope={scope} />}
      <h3>Links para divulgação</h3>
      <p>Copie o link correspondente ao canal para separar as campanhas.</p>
      <div className="acq-links">
        {links.map(({ url, label }) => (
          <button
            type="button"
            key={label}
            onClick={() => void copy(label, url)}
          >
            {label}
          </button>
        ))}
      </div>
      <div role="status">
        {copied && "Link copiado · " + copied}
        {fallback && (
          <label>
            Copie este endereço
            <input
              readOnly
              value={fallback}
              onFocus={(e) => e.target.select()}
            />
          </label>
        )}
      </div>
    </article>
  );
}
