import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetOperationalFixtures } from "./operationalRepositoryMock";

vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);

beforeEach(() => resetOperationalFixtures());

import { renderApp } from "./renderApp";

describe("Rotas", () => {
  it.each([
    ["/leads", "Leads"],
    ["/clientes", "Clientes"],
    ["/casos", "Casos"],
    ["/tarefas", "Tarefas"],
    ["/configuracoes", "Configurações"],
    ["/ajuda", "Central de ajuda"],
  ])("%s abre a página '%s'", async (path, title) => {
    renderApp(path);

    expect(
      await screen.findByRole(
        "heading",
        { level: 1, name: title },
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();

    expect(
      screen.getByText(title, { selector: ".breadcrumb strong" }),
    ).toBeInTheDocument();
  });

  it("mantém o menu lateral em qualquer rota (link direto)", async () => {
    renderApp("/casos");

    const nav = await screen.findByRole("navigation", {
      name: "Navegação principal",
    });

    expect(within(nav).getByRole("link", { name: "Casos" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("mostra 'Página não encontrada' para endereços inexistentes", async () => {
    renderApp("/isso-nao-existe");

    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: "Página não encontrada",
      }),
    ).toBeInTheDocument();
  });

  it("o botão 'Novo lead' leva ao formulário de novo lead", async () => {
    const user = userEvent.setup();
    renderApp("/");

    await user.click(await screen.findByRole("link", { name: /Novo lead/ }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Novo lead" }),
    ).toBeInTheDocument();
  });

  it("'Ver todas' das tarefas leva à lista de tarefas", async () => {
    const user = userEvent.setup();
    renderApp("/");

    await user.click(await screen.findByRole("link", { name: /^Ver todas/ }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Tarefas" }),
    ).toBeInTheDocument();
  });
});
