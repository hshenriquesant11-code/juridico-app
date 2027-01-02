import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Outlet, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { DayFocus } from "./DayFocus";

const today = "2026-12-31";
const late = {
  status: "pending",
  title: "Prazo anterior",
  due_date: "2026-12-29",
  priority: "low",
  organization_id: "a",
};
function openFocus(
  data: unknown[],
  allowed = true,
  notices: number | null = 0,
) {
  const queryFn = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { queryFn } } });
  client.setQueryData(["tasks", "a"], data);
  client.setQueryData(["tasks", "b"], [late]);
  client.setQueryData(["djen", "b", "user", "pending"], 42);
  client.setQueryData(["djen", "a", "other", "pending"], 77);
  client.setQueryData(["djen", "a", "user", "pending"], notices);
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Routes>
          <Route
            element={
              <Outlet
                context={{
                  canAnalyzeDocuments: allowed,
                  noticeOwner: allowed ? "user" : undefined,
                }}
              />
            }
          >
            <Route
              path="/"
              element={<DayFocus organizationId="a" today={today} hour={9} />}
            />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { client, queryFn };
}
it("percorre os grupos em aberto e só usa os avisos do membro e escritório atuais", () => {
  const { queryFn } = openFocus(
    [
      late,
      {
        ...late,
        priority: "high",
        title: "Protocolar recurso",
        status: "in_progress",
      },
      { ...late, due_date: today },
      { ...late, status: "completed" },
      { ...late, status: "canceled" },
      { ...late, organization_id: "b" },
      { ...late, due_date: null },
      { ...late, due_date: "2027-01-02" },
    ],
    true,
    3,
  );
  const next = () =>
    fireEvent.click(screen.getByRole("button", { name: "Próxima prioridade" }));
  expect(screen.getByText("2 tarefas em atraso")).toBeVisible();
  expect(
    screen.getByText("29/12/2026 · Alta prioridade · Protocolar recurso"),
  ).toBeVisible();
  expect(screen.getByRole("link", { name: "Revisar atrasos" })).toHaveAttribute(
    "href",
    "/tarefas?filtro=atrasadas",
  );
  expect(
    screen.getByRole("link", { name: "Analisar intimação" }),
  ).toHaveAttribute("href", "/documentos#nia-documentos");
  next();
  expect(screen.getByText("1 tarefa vence hoje")).toBeVisible();
  next();
  expect(screen.getByText("3 intimações por conferir")).toBeVisible();
  expect(
    screen.getByRole("link", { name: "Abrir intimações" }),
  ).toHaveAttribute("href", "/intimacoes");
  next();
  expect(screen.getByText("1 tarefa sem data")).toBeVisible();
  next();
  expect(screen.getByText("1 tarefa agendada")).toBeVisible();
  next();
  expect(screen.getByText("2 tarefas em atraso")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Prioridade anterior" }));
  expect(
    screen.getByRole("link", { name: "Ver próximas tarefas" }),
  ).toHaveAttribute("href", "/tarefas?filtro=futuras");
  expect(queryFn).not.toHaveBeenCalled();
});
it("não exibe atalhos de documentos nem de intimações sem acesso, mesmo com dados em cache", () => {
  const { client } = openFocus([], false, 9);
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(screen.getByRole("link", { name: "Ir para tarefas" })).toHaveAttribute(
    "href",
    "/tarefas",
  );
  expect(
    client
      .getQueryCache()
      .getAll()
      .every((q) => q.getObserversCount() === 0),
  ).toBe(true);
});
it("sugere análise local na agenda vazia e reage a nova publicação sem abrir outro canal de consulta", async () => {
  const { client } = openFocus([]);
  expect(
    screen.getByRole("link", { name: "Analisar PDF com a NIA" }),
  ).toHaveAttribute("href", "/documentos#nia-documentos");
  client.setQueryData(["djen", "a", "user", "pending"], 1);
  expect(await screen.findByText("1 intimação por conferir")).toBeVisible();
});

it("abre uma prioridade diretamente sem consultar outros dados", () => {
  const { queryFn } = openFocus([late, { ...late, due_date: null }], true, 5);
  const notices = screen.getByRole("button", {
    name: "Intimações · 5 intimações por conferir",
  });
  fireEvent.click(notices);
  expect(notices).toHaveAttribute("aria-pressed", "true");
  expect(
    screen.getByRole("link", { name: "Abrir intimações" }),
  ).toHaveAttribute("href", "/intimacoes");
  fireEvent.click(screen.getByRole("button", { name: "Próxima prioridade" }));
  expect(notices).toHaveAttribute("aria-pressed", "false");
  expect(
    screen.getByRole("heading", { name: "1 tarefa sem data" }),
  ).toBeVisible();
  expect(queryFn).not.toHaveBeenCalled();
});

it("permite atualizar uma contagem indisponível em vez de sugerir primeiro uso", async () => {
  const { queryFn } = openFocus([], true, null);
  queryFn.mockResolvedValue(2);
  expect(screen.getByRole("alert")).toHaveTextContent("as intimações");
  expect(screen.queryByText("Por onde começar")).toBeNull();
  fireEvent.click(screen.getByText("Tentar novamente"));
  expect(await screen.findByText("2 intimações por conferir")).toBeVisible();
  expect(queryFn).toHaveBeenCalledTimes(1);
});
