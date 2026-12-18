import { createContext } from "react";
import type { Session, SupabaseClient, User } from "@supabase/supabase-js";

export type OAuthProvider = "google" | "apple";
export type OrganizationRole = "owner" | "admin" | "lawyer" | "collaborator";

export interface OrganizationSummary {
  id: string;
  name: string;
  role: OrganizationRole | string;
}

export interface OrganizationContextData {
  profileName: string | null;
  organizations: OrganizationSummary[];
}

export interface AuthContextValue {
  authClient: SupabaseClient | null;
  session: Session | null;
  user: User | null;
  loading: boolean;
  isConfigured: boolean;
  initializationError: string | null;
  isPasswordRecovery: boolean;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signInWithOAuth: (provider: OAuthProvider) => Promise<void>;
  signUp: (
    fullName: string,
    email: string,
    password: string,
    visit?: string,
  ) => Promise<{ needsEmailConfirmation: boolean }>;
  sendPasswordReset: (email: string) => Promise<void>;
  updatePassword: (password: string) => Promise<void>;
  signOut: () => Promise<void>;
  loadOrganizationContext: () => Promise<OrganizationContextData>;
  createOrganization: (name: string) => Promise<string>;
  checkOrganizationSubscription: (organizationId: string) => Promise<boolean>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
