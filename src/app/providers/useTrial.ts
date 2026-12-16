import { useQuery } from "@tanstack/react-query";
import { useAuth } from "./useAuth";
import { useOrganization } from "./OrganizationContext";
export function useTrial() {
  const { authClient, user } = useAuth();
  const { organization, subscriptionStatus } = useOrganization();
  const id = organization?.id;
  return useQuery({
    queryKey: ["office-trial", user?.id, id, subscriptionStatus],
    enabled:
      !!id &&
      !!user &&
      !!authClient &&
      (subscriptionStatus === "active" || subscriptionStatus === "inactive"),
    retry: false,
    staleTime: 15000,
    refetchInterval: 30000,
    queryFn: async () => {
      const { data, error } = await authClient!.rpc("office_trial", {
        p_org: id,
        p_start: false,
      });
      if (error) throw error;
      return data as { state: string; ends?: string } | null;
    },
  });
}
