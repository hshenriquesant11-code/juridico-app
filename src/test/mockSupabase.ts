import { vi } from "vitest";
import type { Session, SupabaseClient, User } from "@supabase/supabase-js";

export interface TestOrganization {
  id: string;
  name: string;
  role: string;
}

export function createTestSupabaseClient(options?: {
  authenticated?: boolean;
  hasOrganization?: boolean;
  passwordRecovery?: boolean;
  organizations?: TestOrganization[];
  trialEligible?: boolean;
  sections?: string[];
  subscriptionActive?: boolean;
  subscriptionError?: boolean;
  founderAvailability?: number;
}) {
  const defaultOrganizations: TestOrganization[] =
    options?.organizations ??
    (options?.hasOrganization === false
      ? []
      : [
          {
            id: "org-test-001",
            name: "Escritório de Teste",
            role: "owner",
          },
        ]);

  const state = {
    authenticated: options?.authenticated ?? true,
    hasOrganization: defaultOrganizations.length > 0,
    organizations: [...defaultOrganizations],
    passwordRecovery: options?.passwordRecovery ?? false,
  };

  const user = {
    id: "user-test-001",
    email: "teste@neka.local",
    user_metadata: { full_name: "Usuário de Teste" },
  } as unknown as User;

  const currentSession = () =>
    (state.authenticated
      ? { user, access_token: "session-test" }
      : null) as Session | null;

  let authListener: ((event: string, session: Session | null) => void) | null =
    null;

  const auth = {
    mfa: {
      getAuthenticatorAssuranceLevel: vi.fn(async () => ({
        data: { currentLevel: "aal1", nextLevel: "aal1" },
        error: null,
      })),
    },
    onAuthStateChange(callback: typeof authListener) {
      authListener = callback;

      if (state.authenticated && state.passwordRecovery) {
        authListener?.("PASSWORD_RECOVERY", currentSession());
      }

      return {
        data: {
          subscription: {
            unsubscribe: () => undefined,
          },
        },
      };
    },

    getSession: async () => ({
      data: { session: currentSession() },
      error: null,
    }),

    signInWithPassword: vi.fn(async (): Promise<{ error: Error | null }> => {
      state.authenticated = true;
      state.passwordRecovery = false;
      authListener?.("SIGNED_IN", currentSession());
      return { error: null };
    }),

    signInWithOAuth: vi.fn(async () => ({ error: null })),

    signUp: vi.fn(async () => ({
      data: { session: null },
      error: null,
    })),

    resetPasswordForEmail: vi.fn(async () => ({ error: null })),

    updateUser: vi.fn(async () => ({ error: null })),

    signOut: vi.fn(async () => {
      state.authenticated = false;
      state.passwordRecovery = false;
      authListener?.("SIGNED_OUT", null);
      return { error: null };
    }),
  };

  const pages: {
    table: string;
    filters: Record<string, unknown>;
    range: number[];
  }[] = [];
  const from = (table: string) => {
    const filters = new Map<string, unknown>();

    const result = () => {
      if (table === "profiles") {
        return {
          data: { full_name: "Usuário de Teste" },
          error: null,
        };
      }

      if (table === "organization_members") {
        return {
          data: state.organizations.map((organization) => ({
            organization_id: organization.id,
            role: organization.role,
          })),
          error: null,
        };
      }

      if (table === "organizations") {
        const requestedIds = filters.get("id") as string[] | undefined;
        const rows = requestedIds
          ? state.organizations.filter((organization) =>
              requestedIds.includes(organization.id),
            )
          : state.organizations;
        return {
          data: rows.map(({ id, name }) => ({ id, name })),
          error: null,
        };
      }

      return { data: null, error: null };
    };

    const builder: Record<string, unknown> = {};

    builder.select = () => builder;
    builder.eq = (column: string, value: unknown) => {
      filters.set(column, value);
      return builder;
    };
    builder.in = (column: string, values: unknown[]) => {
      filters.set(column, values);
      return builder;
    };
    builder.order = () => builder;
    builder.limit = () => builder;
    builder.range = (start: number, end: number) => {
      pages.push({
        table,
        filters: Object.fromEntries(filters),
        range: [start, end],
      });
      return builder;
    };
    builder.maybeSingle = async () => result();
    builder.single = async () => result();
    builder.then = (
      resolve: (value: unknown) => unknown,
      reject?: (reason: unknown) => unknown,
    ) => Promise.resolve(result()).then(resolve, reject);

    return builder;
  };

  let started = false;
  const client = {
    auth,
    from,
    rpc: vi.fn(
      async (
        functionName: string,
        args?: {
          p_start?: boolean;
          p_name?: string;
          p_organization_id?: string;
        },
      ) => {
        if (functionName === "office_sections")
          return {
            data: options?.sections ?? [
              "leads",
              "clientes",
              "casos",
              "intimacoes",
              "tarefas",
              "documentos",
            ],
            error: null,
          };
        if (functionName === "office_trial") {
          if (options?.trialEligible && args?.p_start) started = true;
          return {
            data: started
              ? {
                  state: "trial",
                  ends: new Date(Date.now() + 604800000).toISOString(),
                }
              : { state: options?.trialEligible ? "eligible" : "unavailable" },
            error: null,
          };
        }
        if (functionName === "has_active_organization_subscription") {
          if (options?.subscriptionError) {
            return {
              data: null,
              error: new Error("Falha simulada ao verificar assinatura."),
            };
          }
          return {
            data: started || (options?.subscriptionActive ?? true),
            error: null,
          };
        }

        if (
          functionName === "neka_founder_availability" &&
          options?.founderAvailability !== undefined
        )
          return { data: options.founderAvailability, error: null };
        if (functionName === "create_organization") {
          const organization: TestOrganization = {
            id: `org-created-${state.organizations.length + 1}`,
            name: args?.p_name ?? "Novo Escritório",
            role: "owner",
          };
          state.organizations.push(organization);
          state.hasOrganization = true;
          return { data: organization.id, error: null };
        }

        return {
          data: null,
          error: new Error(`RPC não simulado: ${functionName}`),
        };
      },
    ),
  } as unknown as SupabaseClient;

  return { client, auth, state, user, pages };
}
