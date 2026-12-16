import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useAuth } from "./useAuth";
import { useOrganization } from "./OrganizationContext";
import "./trial.css";

import { useTrial } from "./useTrial";
export function TrialBanner() {
  const { organization, refreshSubscription, subscriptionStatus } =
    useOrganization();
  const { authClient } = useAuth();
  const cache = useQueryClient();
  const trial = useTrial();
  const activate = useMutation({
    retry: false,
    mutationFn: async () => {
      const { data, error } = await authClient!.rpc("office_trial", {
        p_org: organization!.id,
        p_start: true,
      });
      if (error || data?.state !== "trial") throw Error();
    },
    onSettled: async () => {
      await Promise.allSettled([
        cache.invalidateQueries({ queryKey: ["office-trial"] }),
        refreshSubscription(),
      ]);
    },
  });
  const t = trial.data;
  if (!organization || !t || trial.isError) return null;
  const manage = ["admin", "owner"].includes(organization.role);
  if (t.state === "trial" && t.ends && subscriptionStatus === "active")
    return (
      <aside className="trial-note">
        <span>
          <strong>
            Teste grátis até{" "}
            {new Date(t.ends).toLocaleString("pt-BR", {
              dateStyle: "short",
              timeStyle: "short",
              timeZone: "America/Sao_Paulo",
            })}
          </strong>{" "}
          (Brasília) · Sem cobrança automática.
        </span>
        {manage && <Link to="/configuracoes?aba=assinatura">Ver planos</Link>}
      </aside>
    );
  if (subscriptionStatus !== "inactive") return null;
  if (t.state === "ended")
    return (
      <aside className="trial-note">
        Teste encerrado. Nenhuma cobrança automática foi feita pelo teste.
        {manage && (
          <Link to="/configuracoes?aba=assinatura">Escolher plano</Link>
        )}
      </aside>
    );
  if (t.state !== "eligible" || organization.role !== "owner") return null;
  return (
    <aside className="trial-note">
      <span>
        <strong>Experimente a NEKA por 7 dias</strong>
        <br />
        Até cinco pessoas. Sem cartão e sem cobrança automática. O período
        começa ao clicar.
      </span>
      <button
        type="button"
        disabled={activate.isPending}
        onClick={() => activate.mutate()}
      >
        {activate.isPending ? "Ativando…" : "Ativar 7 dias grátis"}
      </button>
      {activate.isError && (
        <span role="alert">
          Não foi possível confirmar a ativação. Atualize a página para
          verificar.
        </span>
      )}
    </aside>
  );
}
