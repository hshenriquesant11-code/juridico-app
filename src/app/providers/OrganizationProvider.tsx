import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./useAuth";
import { OrganizationContext } from "./OrganizationContext";
import type { OrganizationSummary } from "./auth-context";
import { ScopedQueries } from "./AppProviders";
import { OfficeAccessContext, useOfficeAccess } from "./useSections";
import { SessionQueryContext } from "./useSessionQueryClient";

const ACTIVE_ORGANIZATION_STORAGE_PREFIX = "neka.active-organization.";
const EMPTY_ORGANIZATIONS: OrganizationSummary[] = [];

type OrganizationSelection = {
  userId: string | null;
  organizationId: string | null;
};

function readStoredOrganization(userId: string): string | null {
  try {
    return window.localStorage.getItem(
      `${ACTIVE_ORGANIZATION_STORAGE_PREFIX}${userId}`,
    );
  } catch {
    return null;
  }
}

function storeOrganization(userId: string, organizationId: string): void {
  try {
    window.localStorage.setItem(
      `${ACTIVE_ORGANIZATION_STORAGE_PREFIX}${userId}`,
      organizationId,
    );
  } catch {
    // A seleção continua funcional durante a sessão se o storage estiver indisponível.
  }
}

function clearStoredOrganization(userId: string): void {
  try {
    window.localStorage.removeItem(
      `${ACTIVE_ORGANIZATION_STORAGE_PREFIX}${userId}`,
    );
  } catch {
    // A ausência de storage não deve impedir o uso da aplicação.
  }
}

export function OrganizationProvider({ children }: { children?: ReactNode }) {
  const {
    user,
    loadOrganizationContext,
    createOrganization,
    checkOrganizationSubscription,
  } = useAuth();
  const queryClient = useQueryClient();
  const userId = user?.id ?? null;
  const { state } = useLocation();

  const query = useQuery({
    queryKey: ["organization-context", userId],
    queryFn: async ({ signal }) => {
      const data = await loadOrganizationContext();
      signal.throwIfAborted();
      return data;
    },
    gcTime: 0,
    enabled: Boolean(userId),
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: "always",
    retry: 1,
  });

  const organizations = query.isError
    ? EMPTY_ORGANIZATIONS
    : (query.data?.organizations ?? EMPTY_ORGANIZATIONS);
  const [selection, setSelection] = useState<OrganizationSelection>(() => ({
    userId,
    organizationId:
      userId &&
      state?.acceptedUserId === userId &&
      typeof state.acceptedOrganizationId === "string"
        ? state.acceptedOrganizationId
        : userId
          ? readStoredOrganization(userId)
          : null,
  }));

  // A seleção pertence ao usuário autenticado. Quando a conta muda, a preferência
  // é lida para o novo usuário sem sincronizar estado React dentro de um effect.
  const selectedOrganizationId =
    selection.userId === userId
      ? selection.organizationId
      : userId
        ? readStoredOrganization(userId)
        : null;

  const organization =
    organizations.find((item) => item.id === selectedOrganizationId) ??
    organizations[0] ??
    null;

  const access = useOfficeAccess(organization);
  const subscriptionQuery = useQuery({
    queryKey: [
      "organization-subscription-entitlement",
      userId,
      organization?.id,
    ],
    queryFn: async ({ signal }) => {
      if (!organization?.id) {
        throw new Error(
          "Nenhum escritório está selecionado para validar a assinatura.",
        );
      }
      const active = await checkOrganizationSubscription(organization.id);
      signal.throwIfAborted();
      return active;
    },
    enabled: Boolean(userId && organization?.id),
    gcTime: 0,
    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: "always",
    retry: 1,
  });

  const subscriptionStatus: "loading" | "active" | "inactive" | "error" =
    !organization?.id || subscriptionQuery.isPending
      ? "loading"
      : subscriptionQuery.isError
        ? "error"
        : subscriptionQuery.data === true
          ? "active"
          : "inactive";

  const refreshSubscription = async (): Promise<void> => {
    const result = await subscriptionQuery.refetch();
    if (result.error) throw result.error;
  };

  // Este effect sincroniza apenas o armazenamento externo; não chama setState.
  useEffect(() => {
    if (!userId || query.isPending || query.isError) return;

    if (organization?.id) {
      storeOrganization(userId, organization.id);
    } else {
      clearStoredOrganization(userId);
    }
  }, [userId, query.isPending, query.isError, organization?.id]);

  const refresh = async (): Promise<void> => {
    const result = await query.refetch();
    if (result.error) throw result.error;
  };

  const selectOrganization = (organizationId: string): void => {
    if (!userId) {
      throw new Error(
        "É necessário estar autenticado para trocar de escritório.",
      );
    }

    const target = organizations.find((item) => item.id === organizationId);
    if (!target) {
      throw new Error("Você não possui acesso a esse escritório.");
    }

    if (organization?.id === target.id) return;

    storeOrganization(userId, target.id);
    setSelection({ userId, organizationId: target.id });
  };

  const create = async (name: string): Promise<void> => {
    const newOrganizationId = await createOrganization(name);
    await refresh();

    if (userId) {
      storeOrganization(userId, newOrganizationId);
      setSelection({ userId, organizationId: newOrganizationId });
    }
  };

  const value = {
    profileName: query.data?.profileName ?? null,
    organizations,
    organization,
    // Uma atualização em segundo plano não deve apagar formulários abertos.
    loading: query.isPending,
    error: query.isError
      ? "Não foi possível carregar os dados dos escritórios. Tente novamente."
      : null,
    subscriptionStatus,
    refreshSubscription,
    refresh,
    create,
    selectOrganization,
  };

  // O cliente externo mantém apenas a sessão e os controles de acesso.
  // Mudanças automáticas de vínculo, papel ou seção têm o mesmo efeito de
  // uma troca manual. Revalidações sem alteração preservam o rascunho.
  const scope = JSON.stringify([
    userId,
    organization?.id,
    organization?.role,
    access.keys,
    access.failed,
    subscriptionStatus === "active",
  ]);
  return (
    <OrganizationContext.Provider value={value}>
      <OfficeAccessContext.Provider value={access}>
        <SessionQueryContext.Provider value={queryClient}>
          <ScopedQueries key={scope}>{children ?? <Outlet />}</ScopedQueries>
        </SessionQueryContext.Provider>
      </OfficeAccessContext.Provider>
    </OrganizationContext.Provider>
  );
}
