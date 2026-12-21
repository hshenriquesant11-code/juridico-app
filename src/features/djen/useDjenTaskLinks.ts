import { useQuery } from "@tanstack/react-query";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { useAuth } from "../../app/providers/useAuth";
import { useSections } from "../../app/providers/useSections";

type TaskLink = {
  task_id: string;
  source_id: string;
  responsible_id: string | null;
};

export function useDjenTaskLinks() {
  const { organization, subscriptionStatus } = useOrganization();
  const { authClient, user } = useAuth();
  const { can } = useSections();
  const org = organization?.id;
  const enabled = Boolean(
    org &&
    authClient &&
    user &&
    subscriptionStatus === "active" &&
    can("tarefas") &&
    can("intimacoes"),
  );
  const query = useQuery({
    queryKey: ["djen-task-links", org, user?.id, enabled],
    enabled,
    staleTime: 15000,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: "always",
    queryFn: async () => {
      const byTask = new Map<string, TaskLink>();
      const byNotice = new Map<string, TaskLink[]>();
      for (let offset = 0; ; offset += 250) {
        const { data, error } = await authClient!
          .from("djen_task_links")
          .select("task_id,source_id,responsible_id")
          .eq("organization_id", org!)
          .order("task_id")
          .range(offset, offset + 249);
        if (error) throw new Error("Não foi possível confirmar os vínculos.");
        const rows = (data ?? []) as TaskLink[];
        for (const row of rows) {
          byTask.set(row.task_id, row);
          const tasks = byNotice.get(row.source_id) ?? [];
          tasks.push(row);
          byNotice.set(row.source_id, tasks);
        }
        if (rows.length < 250) return { byTask, byNotice };
      }
    },
  });
  return {
    links: enabled && query.isSuccess ? query.data : undefined,
    failed: enabled && query.isError,
    retry: query.refetch,
  };
}
