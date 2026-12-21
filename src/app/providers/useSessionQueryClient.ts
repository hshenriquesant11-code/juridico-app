import { createContext, useContext } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";

// O segundo fator pertence à sessão, inclusive quando configurado dentro de
// um escritório. Na tela de login só existe o cliente externo.
export const SessionQueryContext = createContext<QueryClient | undefined>(
  undefined,
);

export function useSessionQueryClient() {
  return useQueryClient(useContext(SessionQueryContext));
}
