/* eslint-disable react-refresh/only-export-components */
import { lazy, Suspense, type ReactNode } from "react";
import { createBrowserRouter, type RouteObject } from "react-router-dom";
import { AppShell } from "../components/layout/AppShell";
import { NotFoundPage } from "../components/layout/NotFoundPage";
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

const DashboardPage = lazy(() =>
  import("../features/dashboard/DashboardPage").then(({ DashboardPage }) => ({
    default: DashboardPage,
  })),
);
const NewLeadPage = lazy(() =>
  import("../features/leads/NewLeadPage").then(({ NewLeadPage }) => ({
    default: NewLeadPage,
  })),
);
const AcceptOrganizationInvitationPage = lazy(() =>
  import("../features/team/TeamManagement").then((module) => ({
    default: module.AcceptOrganizationInvitationPage,
  })),
);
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

function LazyPage({
  children,
  message = "Carregando módulo…",
}: {
  children: ReactNode;
  message?: string;
}) {
  return (
    <Suspense
      fallback={
        <p className="route-loading" role="status">
          {message}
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
  {
    path: "/convite/aceitar",
    element: (
      <LazyPage>
        <AcceptOrganizationInvitationPage />
      </LazyPage>
    ),
  },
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
                      {
                        index: true,
                        element: (
                          <LazyPage message="Carregando painel…">
                            <DashboardPage />
                          </LazyPage>
                        ),
                      },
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
                      {
                        path: "leads/novo",
                        element: (
                          <LazyPage>
                            <NewLeadPage />
                          </LazyPage>
                        ),
                      },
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
