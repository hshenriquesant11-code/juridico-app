import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import { z } from "zod";
import { useAuth } from "../../app/providers/useAuth";
import { MfaSettings } from "./MfaSecurity";
import "./accountSafety.css";

const schema = z.object({
  others: z.number().int().nonnegative(),
  recent: z.number().int().nonnegative(),
  burst: z.boolean(),
  sessions: z
    .array(
      z.object({
        current: z.boolean(),
        started: z.iso.datetime({ offset: true }),
        device: z.enum([
          "iPhone",
          "iPad",
          "Android",
          "Windows",
          "Linux",
          "Mac",
          "Dispositivo",
        ]),
      }),
    )
    .max(10)
    .nullable(),
  requests: z
    .array(
      z.object({
        purpose: z.enum(["download", "nia", "remove"]),
        at: z.iso.datetime({ offset: true }),
      }),
    )
    .max(10)
    .nullable(),
});
const date = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
});
const purposes = {
  download: "Download",
  nia: "Leitura pela NIA",
  remove: "Exclusão",
};
const safetyUrl = "/configuracoes?aba=seguranca";
function useSafety(org: string, detail: boolean) {
  const { authClient, user } = useAuth();
  return useQuery({
    queryKey: ["account-safety", user?.id, org, detail],
    enabled: !!authClient && !!user && !!org,
    staleTime: 30_000,
    gcTime: 0,
    refetchInterval: 120_000,
    refetchOnWindowFocus: "always",
    retry: false,
    queryFn: async () => {
      const { data, error } = await authClient!.rpc("account_safety", {
        p_org: org,
        p_detail: detail,
      });
      if (error?.code === "PT401") return "ended" as const;
      const parsed = schema.safeParse(data);
      if (
        error ||
        !parsed.success ||
        (detail && !parsed.data.sessions?.some((s) => s.current))
      )
        throw Error("Consulta indisponível");
      return parsed.data;
    },
  });
}
function signal(s: z.infer<typeof schema>) {
  if (s.burst)
    return "Sua conta solicitou 10 ou mais documentos diferentes deste escritório nos últimos 10 minutos.";
  if (s.recent > 0)
    return "Há outra sessão da sua conta iniciada nas últimas 24 horas.";
  return "";
}
export function SafetyWatch({
  org,
  children,
}: {
  org: string;
  children: ReactNode;
}) {
  const { pathname, search } = useLocation();
  const q = useSafety(org, false);
  const { signOut } = useAuth();
  const [failed, setFailed] = useState(false);
  const [dismissed, setDismissed] = useState("");
  if (q.data === "ended")
    return (
      <div role="alert" className="safety-alert">
        Esta sessão terminou. Entre novamente para continuar.
        <button
          className="text-button"
          onClick={() => void signOut().catch(() => setFailed(true))}
        >
          Voltar ao login
        </button>
        {failed && <p>Atualize a página para tentar novamente.</p>}
      </div>
    );
  const message = q.data && !q.isError ? signal(q.data) : "";
  const key = message + "-" + q.data?.recent;
  return (
    <>
      {message && key !== dismissed && pathname + search !== safetyUrl && (
        <aside role="status" className="safety-alert">
          <span>{message}</span>
          <Link to={safetyUrl}>Revisar acessos</Link>
          <button className="text-button" onClick={() => setDismissed(key)}>
            Dispensar
          </button>
        </aside>
      )}
      {children}
    </>
  );
}
export function AccountSafety({ org }: { org: string }) {
  const { authClient, user } = useAuth();
  const query = useSafety(org, true);
  const cache = useQueryClient();
  const [step, setStep] = useState<
    "idle" | "confirm" | "busy" | "done" | "error"
  >("idle");
  const data = query.data === "ended" ? null : query.data;
  async function endOthers() {
    if (step !== "confirm" || !authClient) return;
    setStep("busy");
    try {
      const result = await authClient.auth.signOut({ scope: "others" });
      if (result.error) throw result.error;
      await cache.invalidateQueries({ queryKey: ["account-safety", user?.id] });
      setStep("done");
    } catch {
      setStep("error");
    }
  }
  return (
    <div className="safety-grid">
      <article className="panel safety-panel">
        <header>
          <h2>Sessões da minha conta</h2>
          <button
            className="text-button"
            disabled={query.isFetching || step === "busy"}
            onClick={() => {
              setStep("idle");
              void query.refetch();
            }}
          >
            Atualizar
          </button>
        </header>
        {query.isPending ? (
          <p role="status">Consultando acessos…</p>
        ) : query.isError || !data ? (
          <p role="alert">
            Não foi possível consultar os acessos. Tente atualizar.
          </p>
        ) : (
          <>
            {signal(data) && (
              <p className="safety-note" role="status">
                {signal(data)} Se não reconhecer a atividade, encerre as outras
                sessões e troque sua senha.
              </p>
            )}
            <p>
              {data.others === 0
                ? "Só esta sessão está aberta."
                : data.others === 1
                  ? "Há mais uma sessão aberta."
                  : "Outras sessões abertas neste momento — " +
                    data.others +
                    "."}{" "}
              Horários locais de início.
            </p>
            <ul>
              {data.sessions?.map((s, i) => (
                <li key={i}>
                  <strong>
                    {s.device}
                    {s.current ? " · Esta sessão" : ""}
                  </strong>
                  <time dateTime={s.started}>
                    {date.format(new Date(s.started))}
                  </time>
                </li>
              ))}
            </ul>
            {data.others >= 10 && (
              <p>Mostrando as 10 sessões mais recentes, incluindo a atual.</p>
            )}
            {data.others > 0 &&
              (step === "confirm" || step === "busy" ? (
                <div role="group" aria-label="Confirmar saída">
                  <p>
                    Você continuará aqui. Nos outros dispositivos será preciso
                    entrar novamente. Links já emitidos ainda podem funcionar
                    por um tempo.
                  </p>
                  <button
                    className="primary-button"
                    disabled={step === "busy"}
                    onClick={() => void endOthers()}
                  >
                    Confirmar saída nos outros dispositivos
                  </button>
                  <button
                    className="text-button"
                    disabled={step === "busy"}
                    onClick={() => setStep("idle")}
                  >
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  className="secondary-button"
                  disabled={query.isFetching}
                  onClick={() => setStep("confirm")}
                >
                  Encerrar outras sessões
                </button>
              ))}
            {step === "done" && (
              <p role="status">Saída solicitada. Esta sessão foi mantida.</p>
            )}
            {step === "error" && (
              <p role="alert">
                Não foi possível confirmar a saída. Atualize os acessos e tente
                novamente.
              </p>
            )}
            {data.requests && (
              <details>
                <summary>Minhas solicitações de documentos</summary>
                <p>
                  Até 10 autorizações recentes deste escritório. A autorização
                  não confirma a conclusão da ação.
                </p>
                {data.requests.length ? (
                  <ul>
                    {data.requests.map((r, i) => (
                      <li key={i}>
                        <span>{purposes[r.purpose]}</span>
                        <time dateTime={r.at}>
                          {date.format(new Date(r.at))}
                        </time>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Ainda não há solicitações.</p>
                )}
              </details>
            )}
          </>
        )}
      </article>
      <article className="panel safety-panel">
        <MfaSettings />
      </article>
    </div>
  );
}
