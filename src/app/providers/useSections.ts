import { useQuery } from "@tanstack/react-query";
import { useOrganization } from "./OrganizationContext";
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
const allowed = [...Object.keys(sections), "financeiro"];
export function useSections() {
  const { organization: o } = useOrganization();
  const { user, authClient } = useAuth();
  const manager = o?.role === "owner" || o?.role === "admin";
  const query = useQuery({
    queryKey: ["office-sections", o?.id, user?.id],
    enabled: !!o && !!user && !manager,
    staleTime: 10000,
    refetchInterval: 15000,
    refetchOnWindowFocus: "always",
    retry: 1,
    queryFn: async () => {
      const { data, error } = await authClient!.rpc("office_sections", {
        p_org: o!.id,
      });
      if (error || !Array.isArray(data)) throw Error("Acesso indisponível");
      return data as string[];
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
