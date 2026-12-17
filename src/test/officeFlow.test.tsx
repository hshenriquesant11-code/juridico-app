import { beforeEach, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "./renderApp";
import {
  getClients,
  resetOperationalFixtures,
} from "./operationalRepositoryMock";
vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);
beforeEach(() => resetOperationalFixtures());
const team = {
  organizations: [{ id: "org-test-001", name: "Equipe", role: "collaborator" }],
};
it("bloqueia link direto e oculta o atalho após restrição", async () => {
  renderApp("/clientes", { ...team, sections: ["tarefas"] });
  expect(
    await screen.findByRole("heading", { name: "Seção restrita" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Clientes" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Tarefas" })).toBeInTheDocument();
});
it("não mostra campos restritos a um membro com acesso básico", async () => {
  const u = userEvent.setup();
  const { mock } = renderApp("/clientes", { ...team, sections: ["clientes"] });
  await u.click(await screen.findByRole("button", { name: "Novo cliente" }));
  expect(screen.queryByLabelText("CPF")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Novo caso" }),
  ).not.toBeInTheDocument();
  expect(mock.client.rpc).not.toHaveBeenCalledWith(
    "client_identity",
    expect.anything(),
  );
});
it("abre o caso com o cliente selecionado, sem dados de identificação na URL", async () => {
  const u = userEvent.setup();
  const { router } = renderApp("/clientes");
  const row = (await screen.findByText("Mariana Oliveira")).closest("tr")!;
  expect(within(row).getByText("Ativo")).toBeInTheDocument();
  expect(within(row).queryByText(/Excluir/)).not.toBeInTheDocument();
  await u.click(within(row).getByRole("link", { name: "Novo caso" }));
  expect(await screen.findByRole("combobox", { name: "Cliente" })).toHaveValue(
    "client-001",
  );
  expect(router.state.location.search).toBe("?cliente=client-001");
});
it("abre a ficha sob demanda e salva com revisão", async () => {
  const u = userEvent.setup();
  const { mock } = renderApp("/clientes");
  const row = (await screen.findByText("Mariana Oliveira")).closest("tr")!;
  const stamp = (await getClients())[0].updated_at;
  expect(mock.client.rpc).not.toHaveBeenCalledWith(
    "client_identity",
    expect.anything(),
  );
  vi.mocked(mock.client.rpc).mockResolvedValueOnce({
    data: { revision: stamp, rg: "001X" },
    error: null,
  } as never);
  await u.click(within(row).getByRole("button", { name: "Editar" }));
  expect(await screen.findByLabelText("RG")).toHaveValue("001X");
  await u.type(screen.getByLabelText("Bairro"), "Centro");
  vi.mocked(mock.client.rpc).mockResolvedValueOnce({
    data: "client-001",
    error: null,
  } as never);
  await u.click(screen.getByRole("button", { name: "Salvar alterações" }));
  expect(await screen.findByText(/Ficha salva/)).toBeInTheDocument();
  expect(mock.client.rpc).toHaveBeenCalledWith(
    "save_client_profile",
    expect.objectContaining({
      p_revision: stamp,
      p_client: "client-001",
      p_form: expect.objectContaining({ rg: "001X", neighborhood: "Centro" }),
    }),
  );
});
it("o caminho sigiloso não pesquisa externamente nem pede credenciais", async () => {
  const u = userEvent.setup();
  const { mock } = renderApp("/intimacoes");
  const invoke = vi.fn();
  const tab = await screen.findByRole("button", {
    name: "Sigiloso ou restrito",
  });
  Object.defineProperty(mock.client, "functions", { value: { invoke } });
  await u.click(tab);
  expect(screen.getByRole("link", { name: /Abrir Jus.br/ })).toHaveAttribute(
    "href",
    "https://www.jus.br/",
  );
  expect(
    screen.queryByLabelText(/Consultar pelo número/),
  ).not.toBeInTheDocument();
  expect(invoke).not.toHaveBeenCalledWith("judicial-search", expect.anything());
});
it("consulta pública vazia não vira indicação de sigilo ou acompanhamento", async () => {
  const u = userEvent.setup();
  const { mock } = renderApp("/intimacoes");
  const input = await screen.findByLabelText(/Consultar pelo número/);
  const invoke = vi.fn(async () => ({
    data: { history: [], start_day: "2026-01-01", end_day: "2026-01-14" },
  }));
  Object.defineProperty(mock.client, "functions", { value: { invoke } });
  await u.type(input, "00000011020268140001");
  await u.click(screen.getByRole("button", { name: "Consultar publicações" }));
  expect(
    await screen.findByText(/Isso não confirma sigilo/),
  ).toBeInTheDocument();
  expect(invoke).toHaveBeenCalledWith("judicial-search", {
    body: { number: "00000011020268140001", org: "org-test-001" },
  });
  expect(
    screen.getByRole("checkbox", { name: /Confirmo que o processo/ }),
  ).not.toBeChecked();
});
