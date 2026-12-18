import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import {
  createTask,
  getCases,
  getClients,
  resetOperationalFixtures,
} from "./operationalRepositoryMock";
import { renderApp } from "./renderApp";
vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);
beforeEach(() => {
  vi.clearAllMocks();
  resetOperationalFixtures();
});
it("vincula o cliente correto à tarefa e remove o caso ao trocar o cliente", async () => {
  const user = userEvent.setup();
  renderApp("/tarefas");
  await user.click(await screen.findByRole("button", { name: "Nova tarefa" }));
  const clients = screen.getByLabelText("Cliente (opcional)");
  const cases = screen.getByLabelText("Caso (opcional)");
  await user.selectOptions(cases, "case-2026-0042");
  expect(clients).toHaveValue("client-001");
  await user.selectOptions(clients, "client-002");
  expect(cases).toHaveValue("");
  expect(within(cases).queryByText(/Aposentadoria por idade/)).toBeNull();
  await user.selectOptions(cases, "case-2026-0039");
  await user.type(screen.getByLabelText("Título"), "Conferir anexos");
  await user.click(screen.getByRole("button", { name: "Salvar tarefa" }));
  expect(await screen.findByText("Conferir anexos")).toBeVisible();
  expect(createTask).toHaveBeenCalledWith(
    "org-test-001",
    expect.objectContaining({
      client_id: "client-002",
      case_id: "case-2026-0039",
    }),
  );
  expect(screen.getAllByText(/João Pedro Santos · NEK-/)).toHaveLength(2);
});
it("quem só recebe Tarefas não carrega clientes e casos nem vê ações exclusivas de gestão", async () => {
  const user = userEvent.setup();
  renderApp("/tarefas", {
    organizations: [
      { id: "org-test-001", name: "Equipe", role: "collaborator" },
    ],
    sections: ["tarefas"],
  });
  await screen.findByText("Retornar contato para Mariana");
  await user.click(screen.getByRole("button", { name: "Nova tarefa" }));
  expect(screen.queryByLabelText("Cliente (opcional)")).toBeNull();
  expect(screen.queryByLabelText("Caso (opcional)")).toBeNull();
  expect(screen.queryByRole("button", { name: "Excluir" })).toBeNull();
  expect(getClients).not.toHaveBeenCalled();
  expect(getCases).not.toHaveBeenCalled();
});
