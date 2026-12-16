/* eslint-disable react-refresh/only-export-components */
import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, type RouteObject } from "react-router-dom";
import { AppShell } from "../components/layout/AppShell";
import { NotFoundPage } from "../components/layout/NotFoundPage";
import { DashboardPage } from "../features/dashboard/DashboardPage";
import { NewLeadPage } from "../features/leads/NewLeadPage";
import {
  AuthCallbackPage,
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
} from "../features/auth/AuthPages";
import { OnboardingPage } from "../features/onboarding/OnboardingPage";
import { OrganizationProvider } from "./providers/OrganizationProvider";
import { RequireOrganization } from "./providers/RequireOrganization";
import { ProtectedRoute } from "./providers/ProtectedRoute";
import { RequireActiveSubscription } from "./providers/RequireActiveSubscription";
import { AcceptOrganizationInvitationPage } from "../features/team/TeamManagement";

const DjenPage = lazy(() => import("../features/djen/DjenPage"));
const FinancePage = lazy(() => import("../features/finance/FinancePage"));
const LeadsPage = lazy(() =>
  import("../features/workspace/WorkspacePages").then((module) => ({
    default: module.LeadsPage,
  })),
);
const ClientsPage = lazy(() =>
  import("../features/workspace/WorkspacePages").then((module) => ({
    default: module.ClientsPage,
  })),
);
const CasesPage = lazy(() =>
  import("../features/workspace/WorkspacePages").then((module) => ({
    default: module.CasesPage,
  })),
);
const DocumentsPage = lazy(() =>
  import("../features/documents/DocumentsPage").then((module) => ({
    default: module.DocumentsPage,
  })),
);
const TasksPage = lazy(() =>
  import("../features/workspace/WorkspacePages").then((module) => ({
    default: module.TasksPage,
  })),
);
const SettingsPage = lazy(() =>
  import("../features/workspace/WorkspacePages").then((module) => ({
    default: module.SettingsPage,
  })),
);
const HelpPage = lazy(() =>
  import("../features/workspace/WorkspacePages").then((module) => ({
    default: module.HelpPage,
  })),
);

function LazyPage({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <p className="route-loading" role="status">
          Carregando módulo…
        </p>
      }
    >
      {children}
    </Suspense>
  );
}

export const routes: RouteObject[] = [
  { path: "/entrar", element: <LoginPage /> },
  { path: "/cadastro", element: <RegisterPage /> },
  { path: "/recuperar-senha", element: <ForgotPasswordPage /> },
  { path: "/redefinir-senha", element: <ResetPasswordPage /> },
  { path: "/auth/callback", element: <AuthCallbackPage /> },
  { path: "/convite/aceitar", element: <AcceptOrganizationInvitationPage /> },
  {
    path: "/",
    element: <ProtectedRoute />,
    children: [
      {
        element: <OrganizationProvider />,
        children: [
          { path: "onboarding", element: <OnboardingPage /> },
          {
            element: <RequireOrganization />,
            children: [
              {
                element: <AppShell />,
                children: [
                  {
                    element: <RequireActiveSubscription />,
                    children: [
                      { index: true, element: <DashboardPage /> },
                      {
                        path: "intimacoes",
                        element: (
                          <LazyPage>
                            <DjenPage />
                          </LazyPage>
                        ),
                      },
                      {
                        path: "financeiro",
                        element: (
                          <LazyPage>
                            <FinancePage />
                          </LazyPage>
                        ),
                      },
                      {
                        path: "leads",
                        element: (
                          <LazyPage>
                            <LeadsPage />
                          </LazyPage>
                        ),
                      },
                      { path: "leads/novo", element: <NewLeadPage /> },
                      {
                        path: "clientes",
                        element: (
                          <LazyPage>
                            <ClientsPage />
                          </LazyPage>
                        ),
                      },
                      {
                        path: "casos",
                        element: (
                          <LazyPage>
                            <CasesPage />
                          </LazyPage>
                        ),
                      },
                      {
                        path: "tarefas",
                        element: (
                          <LazyPage>
                            <TasksPage />
                          </LazyPage>
                        ),
                      },
                    ],
                  },
                  {
                    path: "documentos",
                    element: (
                      <LazyPage>
                        <DocumentsPage />
                      </LazyPage>
                    ),
                  },
                  {
                    path: "configuracoes",
                    element: (
                      <LazyPage>
                        <SettingsPage />
                      </LazyPage>
                    ),
                  },
                  {
                    path: "ajuda",
                    element: (
                      <LazyPage>
                        <HelpPage />
                      </LazyPage>
                    ),
                  },
                  { path: "*", element: <NotFoundPage /> },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
];

export const createAppRouter = () => createBrowserRouter(routes);
