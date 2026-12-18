import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Outlet, useLocation } from "react-router-dom";
import { useAuth } from "./useAuth";
import { OrganizationContext } from "./OrganizationContext";
import type { OrganizationSummary } from "./auth-context";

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
    queryFn: loadOrganizationContext,
    enabled: Boolean(userId),
    staleTime: 30_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: "always",
    retry: 1,
  });

  const organizations = query.data?.organizations ?? EMPTY_ORGANIZATIONS;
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

  const subscriptionQuery = useQuery({
    queryKey: [
      "organization-subscription-entitlement",
      userId,
      organization?.id,
    ],
    queryFn: () => {
      if (!organization?.id) {
        throw new Error(
          "Nenhum escritório está selecionado para validar a assinatura.",
        );
      }
      return checkOrganizationSubscription(organization.id);
    },
    enabled: Boolean(userId && organization?.id),
    staleTime: 15_000,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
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

    // Remove consultas em cache associadas aos escritórios carregados.
    // A seleção visual não concede acesso: o PostgreSQL/RLS continua sendo a autoridade.
    for (const item of organizations) {
      queryClient.removeQueries({
        predicate: (cachedQuery) => cachedQuery.queryKey.includes(item.id),
      });
    }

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

  return (
    <OrganizationContext.Provider value={value}>
      {children ?? <Outlet />}
    </OrganizationContext.Provider>
  );
}
