import { MfaGate } from "../../features/auth/MfaSecurity";
import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./useAuth";

function AccessStatus({ title, detail }: { title: string; detail: string }) {
  return (
    <main className="auth-state auth-state-panel">
      <div className="auth-state-brand">
        <img src="/neka.svg" alt="" width="30" height="30" />
        neka<span>.</span>
      </div>
      <h1>{title}</h1>
      <p>{detail}</p>
    </main>
  );
}

export function ProtectedRoute({ children }: { children?: ReactNode }) {
  const {
    user,
    loading,
    isConfigured,
    initializationError,
    isPasswordRecovery,
  } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <AccessStatus
        title="Verificando acesso"
        detail="Estamos validando sua sessão com segurança."
      />
    );
  }

  if (!isConfigured) {
    return (
      <AccessStatus
        title="Conexão indisponível"
        detail="Atualize a página. Se o acesso continuar indisponível, fale com o suporte da NEKA."
      />
    );
  }

  if (initializationError) {
    return (
      <AccessStatus
        title="Não foi possível validar sua sessão"
        detail="Por segurança, o acesso foi bloqueado. Atualize a página ou tente novamente mais tarde."
      />
    );
  }

  if (!user) {
    return <Navigate to="/entrar" replace state={{ from: location }} />;
  }

  if (isPasswordRecovery) {
    return <Navigate to="/redefinir-senha?flow=recovery" replace />;
  }

  return <MfaGate>{children ?? <Outlet />}</MfaGate>;
}
