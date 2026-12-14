import { createContext, useContext } from "react";
import type {
  OrganizationContextData,
  OrganizationSummary,
} from "./auth-context";

export interface OrganizationContextValue extends OrganizationContextData {
  organization: OrganizationSummary | null;
  loading: boolean;
  error: string | null;
  subscriptionStatus: "loading" | "active" | "inactive" | "error";
  refreshSubscription: () => Promise<void>;
  refresh: () => Promise<void>;
  create: (name: string) => Promise<void>;
  selectOrganization: (organizationId: string) => void;
}

export const OrganizationContext =
  createContext<OrganizationContextValue | null>(null);

export function useOrganization() {
  const context = useContext(OrganizationContext);
  if (!context) {
    throw new Error(
      "useOrganization deve ser utilizado dentro de OrganizationProvider.",
    );
  }
  return context;
}
