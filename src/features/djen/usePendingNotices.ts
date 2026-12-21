import { useQuery } from "@tanstack/react-query";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { useAuth } from "../../app/providers/useAuth";

export function usePendingNotices() {
  const { organization, subscriptionStatus } = useOrganization();
  const { authClient, user } = useAuth();
  const org = organization?.id;
  const count = useQuery({
    queryKey: ["djen", org, user?.id, "pending"],
    enabled: !!org && !!authClient && subscriptionStatus === "active",
    refetchInterval: 120000,
    queryFn: async () => {
      const { count, error } = await authClient!
        .from("djen_notices")
        .select("source_id", { count: "exact", head: true })
        .eq("organization_id", org!)
        .eq("reviewed", false);
      if (error) throw error;
      return count ?? null;
    },
  });
  return count;
}
