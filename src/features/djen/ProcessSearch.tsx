import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useAuth } from "../../app/providers/useAuth";
import { formatNpu, normalizeNpu } from "./number";
import { Link } from "react-router-dom";
class TooManyRequests extends Error {}
type HistoryItem = {
  day: string;
  court: string | null;
  kind: string;
  canceled: boolean;
};
type Result = { history: HistoryItem[]; start_day: string; end_day: string };
const date = (day: string) => day.split("-").reverse().join("/");
function jump(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  if (target instanceof HTMLDetailsElement) target.open = true;
  target.scrollIntoView?.({ block: "start" });
  target
    .querySelector<HTMLElement>(
      "input:not(:disabled),select:not(:disabled),summary,button",
    )
    ?.focus({ preventScroll: true });
}
function official() {
  return (
    <a href="https://www.jus.br/" target="_blank" rel="noopener noreferrer">
      Abrir Jus.br ↗
    </a>
  );
}
export function ProcessSearch({
  org,
  manager,
  initial,
  matched,
  follow,
}: {
  org: string;
  manager: boolean;
  initial: string;
  matched: (n: string) => string | undefined;
  follow: (n: string, id: string) => void;
}) {
  const { authClient } = useAuth();
  const [restricted, setRestricted] = useState(false);
  const [raw, setRaw] = useState(initial);
  const n = normalizeNpu(raw);
  const local = n ? matched(n) : undefined;
  const search = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: async (value: string) => {
      const { data, error } = await authClient!.functions.invoke(
        "judicial-search",
        { body: { org, number: value } },
      );
      if (error?.context?.status === 429) throw new TooManyRequests();
      if (error || !Array.isArray(data?.history)) throw new Error();
      return data as Result;
    },
  });
  const result = search.data;
  return (
    <section className="judicial-start">
      <h2>O que você quer fazer?</h2>
      <nav aria-label="Atalhos de intimações">
        <button type="button" onClick={() => jump("consulta-agora")}>
          Consultar agora<small>Verificar um processo</small>
        </button>
        {manager && (
          <>
            <button type="button" onClick={() => jump("acompanhar-oab")}>
              Cadastrar OAB<small>Receber publicações da inscrição</small>
            </button>
            <button type="button" onClick={() => jump("acompanhar-caso")}>
              Acompanhar um caso<small>Vincular um processo público</small>
            </button>
          </>
        )}
        <button type="button" onClick={() => jump("avisos-pessoais")}>
          Configurar avisos<small>Escolher o que receber</small>
        </button>
        <button type="button" onClick={() => jump("caixa-equipe")}>
          Abrir caixa<small>Conferir o que já chegou</small>
        </button>
      </nav>
      <div id="consulta-agora" className="dj-actions">
        {[false, true].map((r) => (
          <button
            key={String(r)}
            type="button"
            aria-pressed={r === restricted}
            onClick={() => {
              search.reset();
              setRaw("");
              setRestricted(r);
            }}
          >
            {r ? "Sigiloso ou restrito" : "Processo público"}
          </button>
        ))}
      </div>
      {restricted ? (
        <div className="judicial-result">
          <h3>Acesso restrito aos autos</h3>
          <p>
            Para ver as partes, os documentos e o histórico protegido, entre no
            sistema do tribunal com sua própria conta habilitada. A NEKA não
            solicita senha ou certificado.
          </p>
          {official()}
          <details>
            <summary>Como verificar a situação?</summary>
            <p>
              No portal, escolha a consulta processual e informe o número CNJ.
              Se o processo não estiver disponível, verifique sua habilitação
              diretamente com o tribunal. Não compartilhe o conteúdo sigiloso
              nesta caixa.
            </p>
          </details>
        </div>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (n && !search.isPending) search.mutate(n);
            }}
          >
            <label>
              Consultar pelo número do processo
              <input
                aria-invalid={!!raw && !n}
                autoComplete="off"
                placeholder="Cole o número com ou sem pontuação"
                value={raw}
                onChange={(e) => {
                  setRaw(e.target.value);
                  search.reset();
                }}
                maxLength={25}
              />
            </label>
            {raw && !n && (
              <span role="status">
                Confira o número e os dígitos verificadores.
              </span>
            )}
            <button type="submit" disabled={!n || search.isPending}>
              {search.isPending
                ? "Consultando o DJEN…"
                : "Consultar publicações"}
            </button>
          </form>
          <p>
            Consulta pontual dos últimos 14 dias no DJEN. O número é enviado à
            fonte pública. Isso não cadastra um acompanhamento.
          </p>
          {search.isError && (
            <p role="alert">
              {search.error instanceof TooManyRequests
                ? "Aguarde 30 segundos entre consultas."
                : "Não foi possível consultar o DJEN. Tente novamente ou confira no portal oficial."}{" "}
              {official()}
              <span data-nia-recovery="" />
            </p>
          )}
          {result && (
            <div
              className="judicial-result"
              role="region"
              aria-label="Situação do processo"
            >
              <h3>Processo nº {formatNpu(n)}</h3>
              <p>
                DJEN · {date(result.start_day)} a {date(result.end_day)}
              </p>
              <strong>
                {result.history.length
                  ? "Histórico de publicações"
                  : "Nenhuma publicação encontrada neste período"}
              </strong>
              {!result.history.length && (
                <p>
                  Isso não confirma sigilo, inexistência ou ausência de
                  andamento. Confira os autos no tribunal.
                </p>
              )}
              <ol>
                {result.history.map((row, i) => (
                  <li key={i}>
                    <time>{date(row.day)}</time> · {row.kind}
                    {row.court && " · " + row.court}
                    {row.canceled && " · Cancelada"}
                  </li>
                ))}
              </ol>
              <details>
                <summary>Informações gerais e próximos passos</summary>
                <p>
                  Ano indicado no número CNJ · {n.slice(9, 13)}.{" "}
                  {local
                    ? "Já existe um caso com essa referência."
                    : "Consulte o portal do tribunal para verificar os dados completos."}
                </p>
                <p>
                  A última publicação não determina a situação atual ou o prazo.
                  Confirme o teor e o destinatário na fonte oficial.
                </p>
                {official()}
              </details>
              {manager && (
                <div className="office-actions">
                  <button
                    type="button"
                    onClick={() => {
                      follow(n, local ?? "");
                      jump("acompanhar-caso");
                    }}
                  >
                    Preparar acompanhamento
                  </button>
                  {!local && <Link to="/casos">Cadastrar caso</Link>}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
