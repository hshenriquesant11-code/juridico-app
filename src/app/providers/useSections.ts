import { useQuery } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import type { OrganizationSummary } from "./auth-context";
import { useAuth } from "./useAuth";
export const sections = {
  leads: "Leads",
  clientes: "Clientes",
  identidade: "CPF, RG e endereço",
  casos: "Casos",
  intimacoes: "Intimações",
  documentos: "Documentos",
  tarefas: "Tarefas",
};
const memberSections = Object.keys(sections);
const allowed = [...memberSections, "financeiro"];

export function useOfficeAccess(o: OrganizationSummary | null) {
  const { user, authClient } = useAuth();
  const manager = o?.role === "owner" || o?.role === "admin";
  const query = useQuery({
    queryKey: ["office-sections", o?.id, user?.id, o?.role],
    enabled: !!o && !!user && !manager,
    gcTime: 0,
    staleTime: 10000,
    refetchInterval: 15000,
    refetchOnWindowFocus: "always",
    retry: 1,
    queryFn: async ({ signal }) => {
      const { data, error } = await authClient!.rpc("office_sections", {
        p_org: o!.id,
      });
      signal.throwIfAborted();
      if (error || !Array.isArray(data)) throw Error("Acesso indisponível");
      // Ordenação estável evita perder formulários se o servidor só mudar a
      // ordem das permissões. Financeiro permanece exclusivo dos gestores.
      return memberSections.filter(
        (key) =>
          data.includes(key) &&
          (key !== "identidade" || data.includes("clientes")),
      );
    },
  });
  const keys = manager ? allowed : query.isError ? [] : (query.data ?? []);
  return {
    can: (key: string) => keys.includes(key),
    manager,
    keys,
    loading: !manager && query.isPending,
    failed: !manager && query.isError,
    retry: query.refetch,
  };
}

export const OfficeAccessContext = createContext<ReturnType<
  typeof useOfficeAccess
> | null>(null);

export function useSections() {
  const access = useContext(OfficeAccessContext);
  if (!access) throw new Error("useSections requer OrganizationProvider.");
  return access;
}
