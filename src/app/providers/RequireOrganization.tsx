import { Navigate, Outlet } from "react-router-dom";
import { useOrganization } from "./OrganizationContext";
import { useSections } from "./useSections";

export function RequireOrganization() {
  const { organization, loading, error, refresh, subscriptionStatus } =
    useOrganization();
  const { loading: sectionsLoading } = useSections();

  // O primeiro resultado de acesso define a chave do cache do escritório.
  // Montar o menu antes disso descarta cliques e formulários ao trocar a chave.
  if (
    loading ||
    (organization && (sectionsLoading || subscriptionStatus === "loading"))
  ) {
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
