import { useTrial } from "./useTrial";
import { useState } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import { useOrganization } from "./OrganizationContext";

export function RequireActiveSubscription() {
  const { subscriptionStatus, refreshSubscription } = useOrganization();
  const trial = useTrial();
  const navigate = useNavigate();
  const [checking, setChecking] = useState(false);

  const retry = async () => {
    setChecking(true);
    try {
      await refreshSubscription();
    } catch {
      // The context exposes the error state; access remains blocked.
    } finally {
      setChecking(false);
    }
  };

  if (subscriptionStatus === "loading") {
    return (
      <main className="auth-state auth-state-panel" role="status">
        <div className="auth-state-brand">
          <img src="/neka.svg" alt="" width="30" height="30" />
          neka<span>.</span>
        </div>
        <h1>Verificando sua assinatura</h1>
        <p>Estamos confirmando a situação do seu escritório com segurança.</p>
      </main>
    );
  }

  if (subscriptionStatus === "error") {
    return (
      <main className="auth-state auth-state-panel">
        <div className="auth-state-brand">
          <img src="/neka.svg" alt="" width="30" height="30" />
          neka<span>.</span>
        </div>
        <h1>Não foi possível verificar sua assinatura</h1>
        <p>
          Por segurança, os módulos operacionais permanecem bloqueados até
          conseguirmos confirmar seu acesso.
        </p>
        <button
          className="auth-button"
          type="button"
          onClick={() => void retry()}
          disabled={checking}
        >
          {checking ? "Verificando…" : "Tentar novamente"}
        </button>
        <button
          className="auth-button"
          type="button"
          onClick={() => navigate("/configuracoes?aba=assinatura")}
        >
          Ir para configurações
        </button>
      </main>
    );
  }

  if (subscriptionStatus === "inactive") {
    return (
      <main className="auth-state auth-state-panel">
        <div className="auth-state-brand">
          <img src="/neka.svg" alt="" width="30" height="30" />
          neka<span>.</span>
        </div>
        <h1>
          {trial.data?.state === "eligible"
            ? "Escolha como começar"
            : "Assinatura necessária"}
        </h1>
        <p>
          Ative um teste disponível ou escolha um plano para liberar os módulos
          do escritório.
        </p>
        <button
          className="auth-button"
          type="button"
          onClick={() => navigate("/configuracoes?aba=assinatura")}
        >
          Ver planos e regularizar assinatura
        </button>
        <button
          className="auth-button"
          type="button"
          onClick={() => void retry()}
          disabled={checking}
        >
          {checking ? "Verificando…" : "Já regularizei: verificar novamente"}
        </button>
      </main>
    );
  }

  return <Outlet />;
}
