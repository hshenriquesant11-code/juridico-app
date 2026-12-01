import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetOperationalFixtures } from "./operationalRepositoryMock";

vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);

beforeEach(() => resetOperationalFixtures());

import { renderApp } from "./renderApp";

describe("Módulos operacionais", () => {
  it("filtra leads por nome e status", async () => {
    const user = userEvent.setup();
    renderApp("/leads");

    expect(
      await screen.findByRole("heading", { name: "Leads" }, { timeout: 5000 }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText("Buscar registros"), "Fernanda");

    expect(screen.getByText("Fernanda Costa")).toBeInTheDocument();
    expect(screen.queryByText("Mariana Oliveira")).not.toBeInTheDocument();
  });

  it("filtra clientes por texto", async () => {
    const user = userEvent.setup();
    renderApp("/clientes");

    await screen.findByRole("heading", { name: "Clientes" });

    await user.type(
      screen.getByLabelText("Buscar registros"),
      "joao@example.com",
    );

    expect(screen.getByText("João Pedro Santos")).toBeInTheDocument();
    expect(screen.queryByText("Mariana Oliveira")).not.toBeInTheDocument();
  });

  it("filtra casos por etapa", async () => {
    const user = userEvent.setup();
    renderApp("/casos");

    await screen.findByRole("heading", { name: "Casos" });

    await user.selectOptions(screen.getByLabelText("Etapa"), "documents");

    expect(screen.getByText("João Pedro Santos")).toBeInTheDocument();
    expect(screen.queryByText("Fernanda Costa")).not.toBeInTheDocument();
  });

  it("salva a conclusão de uma tarefa e filtra tarefas concluídas", async () => {
    const user = userEvent.setup();
    renderApp("/tarefas");

    await screen.findByRole("heading", { name: "Tarefas" });

    await user.click(
      await screen.findByRole("button", {
        name: "Concluir: Retornar contato para Mariana",
      }),
    );

    expect(
      await screen.findByRole("button", {
        name: "Reabrir: Retornar contato para Mariana",
      }),
    ).toHaveAttribute("aria-pressed", "true");

    await user.click(screen.getByRole("button", { name: /Concluídas/ }));

    expect(
      await screen.findByText("Retornar contato para Mariana"),
    ).toBeInTheDocument();

    expect(
      screen.queryByText("Revisar documentação inicial"),
    ).not.toBeInTheDocument();
  });

  it("mostra as informações de segurança na central de ajuda", async () => {
    renderApp("/ajuda");

    await screen.findByRole("heading", { name: "Central de ajuda" });

    expect(screen.getByText(/Não cadastre CPF/)).toBeInTheDocument();

    expect(screen.getByText("O login já está disponível?")).toBeInTheDocument();
  });
});
