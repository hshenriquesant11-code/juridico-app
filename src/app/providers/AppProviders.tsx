import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AuthProvider } from "./AuthProvider";

export function AppProviders({
  children,
  authClient,
}: {
  children: ReactNode;
  authClient?: SupabaseClient | null;
}) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider client={authClient}>{children}</AuthProvider>
    </QueryClientProvider>
  );
}
