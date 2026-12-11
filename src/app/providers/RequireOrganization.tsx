import { Navigate, Outlet } from "react-router-dom";
import { useOrganization } from "./OrganizationContext";

export function RequireOrganization() {
  const { organization, loading, error, refresh } = useOrganization();

  if (loading) {
    return (
      <div className="auth-state" role="status">
        Carregando seu escritório…
      </div>
    );
  }

  if (error) {
    return (
      <main className="auth-state auth-state-panel">
        <h1>Não foi possível carregar o escritório</h1>
        <p>{error}</p>
        <button className="auth-button" onClick={() => void refresh()}>
          Tentar novamente
        </button>
      </main>
    );
  }

  if (!organization) return <Navigate to="/onboarding" replace />;
  return <Outlet />;
}
