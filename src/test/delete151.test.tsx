import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./renderApp";
import {
  deleteCase,
  deleteClient,
  deleteTask,
  getCases,
  getClients,
  resetOperationalFixtures,
  updateClientStatus,
} from "./operationalRepositoryMock";

vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);

const org = "org-test-001";
const client = "client-001";
const linked =
  'update or delete on table "clients" violates foreign key constraint "cases_client_organization_fkey" on table "cases"';
const casesLink = { name: /Ver casos vinculados/i };

beforeEach(async () => {
  resetOperationalFixtures();
  await updateClientStatus(org, client, "inactive");
  vi.clearAllMocks();
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

async function openActions(restricted = false) {
  const user = userEvent.setup();
  const { router } = renderApp(
    "/clientes",
    restricted
      ? {
          organizations: [{ id: org, name: "Equipe", role: "collaborator" }],
          sections: ["clientes"],
        }
      : {},
  );
  const row = within(
    (await screen.findByText("Mariana Oliveira")).closest("tr")!,
  );
  await user.click(row.getByText("Gerenciar cadastro"));
  return { user, router, row };
}

it("protege o cadastro inativo e abre só os casos da cliente sem iniciar novo cadastro", async () => {
  const { user, router, row } = await openActions();
  deleteClient.mockRejectedValueOnce(new Error(linked));
  await user.click(
    row.getByRole("button", { name: "Excluir definitivamente" }),
  );
  const link = await screen.findByRole("link", casesLink);
  expect(deleteClient).toHaveBeenCalledExactlyOnceWith(org, client);
  expect(screen.getByRole("alert")).toHaveTextContent(/caso/i);
  expect(document.body).not.toHaveTextContent(
    /foreign key|_fkey|update or delete/i,
  );
  expect(row.getByText("Inativo")).toBeVisible();
  expect(link).toHaveAttribute("href", "/casos?vinculo=client-001");
  await user.click(link);
  expect(await screen.findByText("Aposentadoria por idade")).toBeVisible();
  expect(
    screen.queryByText("Benefício por incapacidade temporária"),
  ).toBeNull();
  expect(screen.queryByText("BPC/LOAS")).toBeNull();
  expect(screen.queryByRole("combobox", { name: "Cliente" })).toBeNull();
  expect(router.state.location.search).toBe("?vinculo=client-001");
  expect(deleteCase).not.toHaveBeenCalled();
  expect(deleteTask).not.toHaveBeenCalled();
  expect(await getClients()).toContainEqual(
    expect.objectContaining({ id: client, status: "inactive" }),
  );
});

it("oculta detalhes de erro desconhecido sem alegar dependências inexistentes", async () => {
  const { user, row } = await openActions();
  deleteClient.mockRejectedValueOnce(
    new Error("tenant_private internal-trace-987654 contato@example.com"),
  );
  await user.click(
    row.getByRole("button", { name: "Excluir definitivamente" }),
  );
  const warning = await screen.findByRole("alert");
  expect(warning.textContent?.trim().length).toBeGreaterThan(10);
  expect(document.body).not.toHaveTextContent(
    /tenant_private|internal-trace|contato@example.com/,
  );
  expect(screen.queryByRole("link", casesLink)).toBeNull();
  expect(row.getByText("Inativo")).toBeVisible();
});

it("não oferece exclusão nem acesso aos vínculos a colaborador restrito", async () => {
  const { row } = await openActions(true);
  expect(row.getByText("Inativo")).toBeVisible();
  expect(row.queryByRole("button", { name: /Excluir/ })).toBeNull();
  expect(screen.queryByRole("link", casesLink)).toBeNull();
  expect(deleteClient).not.toHaveBeenCalled();
});

it("respeita desistência e só remove a ficha após confirmação e sucesso", async () => {
  const { row, user } = await openActions();
  const button = row.getByRole("button", { name: "Excluir definitivamente" });
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  await user.click(button);
  expect(deleteClient).not.toHaveBeenCalled();
  await user.click(button);
  await waitFor(() =>
    expect(screen.queryByText("Mariana Oliveira")).toBeNull(),
  );
  expect(deleteClient).toHaveBeenCalledExactlyOnceWith(org, client);
  expect(screen.getByText("João Pedro Santos")).toBeVisible();
});

it("a URL de casos vinculados continua exigindo acesso à seção de casos", async () => {
  renderApp("/casos?vinculo=client-001", {
    organizations: [{ id: org, name: "Equipe", role: "collaborator" }],
    sections: ["clientes"],
  });
  expect(
    await screen.findByRole("heading", { name: "Seção restrita" }),
  ).toBeVisible();
  expect(getCases).not.toHaveBeenCalled();
  expect(screen.queryByText("Aposentadoria por idade")).toBeNull();
});
