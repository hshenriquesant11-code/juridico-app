import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AuthProvider } from "./AuthProvider";
import { useAuth } from "./useAuth";

export function AppProviders({
  children,
  authClient,
}: {
  children: ReactNode;
  authClient?: SupabaseClient | null;
}) {
  return (
    <AuthProvider client={authClient}>
      <AccountBoundary>{children}</AccountBoundary>
    </AuthProvider>
  );
}

function AccountBoundary({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  // O cache e o estado dos formulários pertencem à conta, não apenas ao escritório.
  return <ScopedQueries key={user?.id ?? "guest"}>{children}</ScopedQueries>;
}

// Ao mudar a chave, a próxima árvore já nasce com cache vazio. Uma resposta
// do cliente anterior nunca chega aos novos observadores, nem no primeiro render.
export function ScopedQueries({ children }: { children: ReactNode }) {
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

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // No StrictMode o próximo setup pode reutilizar o mesmo cliente.
      queueMicrotask(() => {
        if (!mounted.current) queryClient.clear();
      });
    };
  }, [queryClient]);
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}
