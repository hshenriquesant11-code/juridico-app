import { render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { AppProviders } from "../app/providers/AppProviders";
import { routes } from "../app/router";
import {
  createTestSupabaseClient,
  type TestOrganization,
} from "./mockSupabase";

/** Renderiza a aplicação completa com uma sessão e organização simuladas por padrão. */
export function renderApp(
  path = "/",
  options?: {
    authenticated?: boolean;
    hasOrganization?: boolean;
    passwordRecovery?: boolean;
    organizations?: TestOrganization[];
    trialEligible?: boolean;
    sections?: string[];
    subscriptionActive?: boolean;
    subscriptionError?: boolean;
    founderAvailability?: number;
  },
) {
  const mock = createTestSupabaseClient(options);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return {
    ...render(
      <AppProviders authClient={mock.client}>
        <RouterProvider router={router} />
      </AppProviders>,
    ),
    router,
    mock,
  };
}
