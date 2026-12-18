import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  attributeSignup,
  rememberVisit,
} from "../../features/auth/attribution";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import {
  AuthContext,
  type AuthContextValue,
  type OAuthProvider,
  type OrganizationContextData,
  type OrganizationSummary,
} from "./auth-context";

type AuthClient = SupabaseClient;

type MembershipRow = {
  organization_id: string;
  role: string;
};

type OrganizationRow = {
  id: string;
  name: string;
};

const hasSupabaseEnvironment = Boolean(
  import.meta.env.VITE_SUPABASE_URL?.trim() &&
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim(),
);

function getRedirectUrl(path: string): string {
  return new URL(path, window.location.origin).toString();
}

function hasPasswordRecoveryRedirect(): boolean {
  if (typeof window === "undefined") return false;

  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));

  return (
    search.get("flow") === "recovery" ||
    search.get("type") === "recovery" ||
    hash.get("type") === "recovery"
  );
}

export function AuthProvider({
  children,
  client,
}: {
  children: ReactNode;
  client?: AuthClient | null;
}) {
  const [authClient, setAuthClient] = useState<AuthClient | null>(
    () => client ?? null,
  );
  const [clientReady, setClientReady] = useState(
    () => client !== undefined || !hasSupabaseEnvironment,
  );
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(() =>
    client !== undefined ? client !== null : hasSupabaseEnvironment,
  );
  const [initializationError, setInitializationError] = useState<string | null>(
    null,
  );
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(() =>
    hasPasswordRecoveryRedirect(),
  );

  useEffect(() => {
    if (client !== undefined || !hasSupabaseEnvironment) return;

    let mounted = true;
    void import("../../lib/supabase/client")
      .then(({ supabase }) => {
        if (!mounted) return;
        setAuthClient(supabase);
        setClientReady(true);
        setLoading(supabase !== null);
      })
      .catch(() => {
        if (!mounted) return;
        setAuthClient(null);
        setClientReady(true);
        setLoading(false);
        setInitializationError(
          "Não foi possível carregar o módulo de autenticação.",
        );
      });

    return () => {
      mounted = false;
    };
  }, [client]);

  useEffect(() => {
    if (!authClient) return;

    let mounted = true;
    let receivedAuthEvent = false;
    const {
      data: { subscription },
    } = authClient.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      receivedAuthEvent = true;
      setSession(nextSession);
      if (event === "PASSWORD_RECOVERY") {
        setIsPasswordRecovery(true);
      } else if (event === "SIGNED_OUT") {
        setIsPasswordRecovery(false);
      } else if (event === "SIGNED_IN" && !hasPasswordRecoveryRedirect()) {
        setIsPasswordRecovery(false);
      }
      setLoading(false);
      setInitializationError(null);
    });

    void authClient.auth
      .getSession()
      .then(({ data, error }) => {
        if (!mounted || receivedAuthEvent) return;
        if (error) {
          setInitializationError("Não foi possível verificar sua sessão.");
        } else {
          setSession(data.session);
        }
        setLoading(false);
      })
      .catch(() => {
        if (!mounted || receivedAuthEvent) return;
        setSession(null);
        setInitializationError("Não foi possível inicializar a autenticação.");
        setLoading(false);
      });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [authClient]);

  useEffect(() => {
    if (authClient && session?.user && !isPasswordRecovery)
      void attributeSignup(authClient, session.user);
  }, [authClient, session, isPasswordRecovery]);

  const requireClient = useCallback((): AuthClient => {
    if (!authClient) {
      throw new Error(
        "Supabase não configurado. Verifique o arquivo .env.local.",
      );
    }
    return authClient;
  }, [authClient]);

  const signInWithPassword = useCallback(
    async (email: string, password: string) => {
      const { error } = await requireClient().auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) throw error;
    },
    [requireClient],
  );

  const signInWithOAuth = useCallback(
    async (provider: OAuthProvider) => {
      const { error } = await requireClient().auth.signInWithOAuth({
        provider,
        options: { redirectTo: getRedirectUrl("/auth/callback") },
      });
      if (error) throw error;
    },
    [requireClient],
  );

  const signUp = useCallback(
    async (
      fullName: string,
      email: string,
      password: string,
      visit?: string,
    ) => {
      const { data, error } = await requireClient().auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            terms_accepted_at: new Date().toISOString(),
          },
          emailRedirectTo: getRedirectUrl("/auth/callback"),
        },
      });
      if (error) throw error;
      if (visit && data.user?.id) {
        rememberVisit(visit, data.user.id);
        if (data.session) void attributeSignup(requireClient(), data.user);
      }
      return { needsEmailConfirmation: !data.session };
    },
    [requireClient],
  );

  const sendPasswordReset = useCallback(
    async (email: string) => {
      const { error } = await requireClient().auth.resetPasswordForEmail(
        email.trim().toLowerCase(),
        { redirectTo: getRedirectUrl("/redefinir-senha?flow=recovery") },
      );
      if (error) throw error;
    },
    [requireClient],
  );

  const updatePassword = useCallback(
    async (password: string) => {
      const { error } = await requireClient().auth.updateUser({ password });
      if (error) throw error;
      setIsPasswordRecovery(false);
    },
    [requireClient],
  );

  const signOut = useCallback(async () => {
    const { error } = await requireClient().auth.signOut({ scope: "local" });
    if (error) throw error;
  }, [requireClient]);

  const loadOrganizationContext =
    useCallback(async (): Promise<OrganizationContextData> => {
      const currentSession = session;
      if (!currentSession?.user) {
        throw new Error(
          "É necessário estar autenticado para carregar os escritórios.",
        );
      }

      const currentClient = requireClient();
      const userId = currentSession.user.id;
      const [
        { data: profile, error: profileError },
        { data: memberships, error: membershipError },
      ] = await Promise.all([
        currentClient
          .from("profiles")
          .select("full_name")
          .eq("id", userId)
          .maybeSingle(),
        currentClient
          .from("organization_members")
          .select("organization_id, role")
          .eq("user_id", userId)
          .order("created_at", { ascending: true }),
      ]);

      if (profileError) throw profileError;
      if (membershipError) throw membershipError;

      const profileName =
        (profile as { full_name?: string | null } | null)?.full_name?.trim() ||
        (currentSession.user.user_metadata?.full_name as string | undefined) ||
        null;

      const membershipRows = (memberships ?? []) as MembershipRow[];
      if (membershipRows.length === 0) {
        return { profileName, organizations: [] };
      }

      const organizationIds = membershipRows.map(
        (membership) => membership.organization_id,
      );
      const { data: organizationRows, error: organizationError } =
        await currentClient
          .from("organizations")
          .select("id, name")
          .in("id", organizationIds);

      if (organizationError) throw organizationError;

      const organizationById = new Map(
        ((organizationRows ?? []) as OrganizationRow[]).map((organization) => [
          organization.id,
          organization,
        ]),
      );

      const organizations: OrganizationSummary[] = membershipRows.map(
        (membership) => {
          const organization = organizationById.get(membership.organization_id);
          if (!organization) {
            throw new Error(
              "Não foi possível carregar um dos escritórios vinculados à conta.",
            );
          }
          return {
            id: organization.id,
            name: organization.name,
            role: membership.role,
          };
        },
      );

      return { profileName, organizations };
    }, [requireClient, session]);

  const createOrganization = useCallback(
    async (name: string): Promise<string> => {
      const normalizedName = name.trim();
      if (normalizedName.length < 2 || normalizedName.length > 160) {
        throw new Error(
          "O nome do escritório deve ter entre 2 e 160 caracteres.",
        );
      }
      const { data, error } = await requireClient().rpc("create_organization", {
        p_name: normalizedName,
      });
      if (error) throw error;
      if (typeof data !== "string" || !data) {
        throw new Error(
          "O banco não retornou o identificador do escritório criado.",
        );
      }
      return data;
    },
    [requireClient],
  );

  const checkOrganizationSubscription = useCallback(
    async (organizationId: string): Promise<boolean> => {
      const { data, error } = await requireClient().rpc(
        "has_active_organization_subscription",
        { p_organization_id: organizationId },
      );
      if (error) throw error;
      if (typeof data !== "boolean") {
        throw new Error(
          "Resposta inválida ao verificar a assinatura do escritório.",
        );
      }
      return data;
    },
    [requireClient],
  );
  const value = useMemo<AuthContextValue>(
    () => ({
      authClient,
      session,
      user: session?.user ?? null,
      loading,
      isConfigured: clientReady && authClient !== null,
      initializationError,
      isPasswordRecovery,
      signInWithPassword,
      signInWithOAuth,
      signUp,
      sendPasswordReset,
      updatePassword,
      signOut,
      loadOrganizationContext,
      createOrganization,
      checkOrganizationSubscription,
    }),
    [
      authClient,
      session,
      loading,
      clientReady,
      initializationError,
      isPasswordRecovery,
      signInWithPassword,
      signInWithOAuth,
      signUp,
      sendPasswordReset,
      updatePassword,
      signOut,
      loadOrganizationContext,
      createOrganization,
      checkOrganizationSubscription,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
