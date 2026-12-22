import { useState } from "react";
import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { supabase } from "../../lib/supabase/client";

import { currentRelease, type Release } from "./releases";

function postponed(key: string) {
  try {
    return sessionStorage.getItem(key) === currentRelease;
  } catch {
    return false;
  }
}

export function useNews(account: string, org: string, enabled: boolean) {
  const client = useQueryClient();
  const queryKey = ["nia-release-reads", account, org] as const;
  const sessionKey = `neka.nia.later:${account}:${org}`;
  const [later, setLater] = useState(() => postponed(sessionKey));
  const reads = useQuery({
    queryKey,
    enabled: enabled && !!supabase,
    staleTime: 30_000,
    refetchOnWindowFocus: "always",
    retry: false,
    networkMode: "always",
    queryFn: async ({ signal }): Promise<string[]> => {
      const { data, error } = await supabase!
        .from("nia_release_reads")
        .select("release_id")
        .eq("organization_id", org)
        .eq("user_id", account)
        .abortSignal(signal);
      signal.throwIfAborted();
      if (error || !Array.isArray(data)) throw Error("Leituras indisponíveis");
      return data.map((row) => row.release_id);
    },
  });

  // Keep simultaneous reads independent, including across remounts of the panel.
  const writes = useMutationState({
    filters: { mutationKey: queryKey, exact: true },
    select: ({ state }) => ({ id: state.variables, status: state.status }),
  });
  const pending = (id: Release) =>
    writes.some((write) => write.id === id && write.status === "pending");
  const save = useMutation({
    mutationKey: queryKey,
    retry: false,
    networkMode: "always",
    mutationFn: async (id: Release) => {
      if (!supabase) throw Error("Leituras indisponíveis");
      const { error } = await supabase.from("nia_release_reads").insert({
        organization_id: org,
        user_id: account,
        release_id: id,
      });
      // Two devices can open the same update at the same time.
      if (error && error.code !== "23505") throw Error("Leitura não salva");
    },
    onSuccess: async (_, id) => {
      await client.cancelQueries({ queryKey, exact: true });
      client.setQueryData<string[]>(queryKey, (rows = []) =>
        rows.includes(id) ? rows : [...rows, id],
      );
    },
  });

  async function mark(id: Release) {
    if (reads.data?.includes(id) || reads.isError || !supabase) return;
    if (reads.isFetching) {
      // Join the original request so an early click cannot erase older receipts.
      const result = await reads.refetch({ cancelRefetch: false });
      if (!result.isSuccess || result.data.includes(id)) return;
    }
    if (
      !client.isMutating({
        mutationKey: queryKey,
        exact: true,
        predicate: (m) => m.state.variables === id,
      })
    )
      save.mutate(id);
  }

  function defer() {
    setLater(true);
    try {
      sessionStorage.setItem(sessionKey, currentRelease);
    } catch {
      // The in-memory choice remains valid if the browser blocks storage.
    }
  }

  async function retry(id: Release) {
    if (reads.isError) {
      const result = await reads.refetch();
      if (result.isSuccess && !result.data.includes(id)) save.mutate(id);
    } else {
      await mark(id);
    }
  }

  return {
    visible:
      reads.isSuccess &&
      !later &&
      !pending(currentRelease) &&
      !reads.data.includes(currentRelease),
    read: (id: Release) => reads.data?.includes(id) ?? false,
    error: (id: Release) =>
      reads.isError ||
      !supabase ||
      (!reads.data?.includes(id) &&
        writes.findLast((write) => write.id === id)?.status === "error"),
    syncing: (id: Release) => reads.isFetching || pending(id),
    mark,
    defer,
    retry,
  };
}
