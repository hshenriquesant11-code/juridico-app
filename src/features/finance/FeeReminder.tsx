import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useOrganization } from "../../app/providers/OrganizationContext";
import { useAuth } from "../../app/providers/useAuth";
import { financePeriod, validMonth } from "./ledger";

export function FeeReminder({ month }: { month: string }) {
  const { organization, subscriptionStatus } = useOrganization();
  const { authClient, user } = useAuth();
  const org = organization?.id;
  const authorized =
    !!user &&
    !!authClient &&
    !!org &&
    validMonth(month) &&
    subscriptionStatus === "active" &&
    (organization.role === "owner" || organization.role === "admin");
  const query = useQuery({
    queryKey: ["finance", org, "open-fees", user?.id, month],
    enabled: authorized,
    retry: false,
    refetchOnWindowFocus: "always",
    queryFn: async ({ signal }) => {
      if (!authorized) throw new Error("Acesso indisponível.");
      const { start, end } = financePeriod(month);
      const { count, error } = await authClient
        .from("finance_entries")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", org)
        .eq("kind", "fee")
        .eq("settled", false)
        .gte("due_on", start)
        .lt("due_on", end)
        .abortSignal(signal);
      if (error || count === null || !Number.isSafeInteger(count) || count < 0)
        throw new Error("Honorários indisponíveis.");
      return count;
    },
  });
  if (!authorized) return null;
  if (query.isPending)
    return <span className="nia-fee">Consultando honorários…</span>;
  if (query.isError)
    return (
      <span className="nia-fee">
        Não consegui atualizar os honorários.{" "}
        <button
          type="button"
          className="text-button"
          onClick={() => void query.refetch()}
        >
          Tentar de novo
        </button>
      </span>
    );
  const [year, number] = month.split("-");
  return (
    <Link
      className="nia-fee"
      to={"/financeiro?mes=" + month + "&filtro=honorarios"}
    >
      Honorários em aberto · {number}/{year} · {query.data}{" "}
      {query.data === 1 ? "parcela" : "parcelas"}
    </Link>
  );
}
