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
describe("rotas de autenticação e primeiro acesso", () => {
  it("redireciona usuário sem sessão para o login e preserva a rota pretendida", async () => {
    const user = userEvent.setup();
    renderApp("/casos", { authenticated: false });
    expect(
      await screen.findByRole("heading", { name: "Entre na sua conta" }),
    ).toBeInTheDocument();
    await user.type(await screen.findByLabelText("E-mail"), "teste@neka.local");
    await user.type(await screen.findByLabelText("Senha"), "senha-segura-123");
    await user.click(await screen.findByRole("button", { name: "Entrar" }));
    expect(
      await screen.findByRole("heading", { name: "Casos" }),
    ).toBeInTheDocument();
  });

  it("encaminha usuário autenticado sem escritório para o onboarding", async () => {
    renderApp("/", { authenticated: true, hasOrganization: false });
    expect(
      await screen.findByRole("heading", {
        name: "Crie o espaço do seu escritório",
      }),
    ).toBeInTheDocument();
  });

  it("cria o escritório pelo fluxo de onboarding e abre a plataforma", async () => {
    const user = userEvent.setup();
    const { mock } = renderApp("/onboarding", {
      authenticated: true,
      hasOrganization: false,
    });
    await user.type(
      await screen.findByLabelText("Nome do escritório"),
      "Santos Advocacia",
    );
    await user.click(screen.getByRole("button", { name: "Criar escritório" }));
    expect(
      await screen.findByRole("region", { name: "Resumo do escritório" }),
    ).toBeInTheDocument();
    expect(mock.client.rpc).toHaveBeenCalledWith("create_organization", {
      p_name: "Santos Advocacia",
    });
  });

  it("encerra a sessão pela ação de sair do shell", async () => {
    const user = userEvent.setup();
    const { mock } = renderApp("/", {
      authenticated: true,
      hasOrganization: true,
    });
    await user.click(
      await screen.findByRole("button", { name: "Sair da conta" }),
    );
    expect(mock.auth.signOut).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole("heading", { name: "Entre na sua conta" }),
    ).toBeInTheDocument();
  });
});
