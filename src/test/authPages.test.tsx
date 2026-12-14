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
describe("páginas de autenticação", () => {
  it("valida o formato do e-mail no login", async () => {
    const user = userEvent.setup();
    const { mock } = renderApp("/entrar", { authenticated: false });
    await user.type(await screen.findByLabelText("E-mail"), "email-invalido");
    await user.type(await screen.findByLabelText("Senha"), "senha-qualquer");
    await user.click(await screen.findByRole("button", { name: "Entrar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("e-mail válido");
    expect(mock.auth.signInWithPassword).not.toHaveBeenCalled();
  });

  it("realiza login e redireciona para o painel após receber a sessão", async () => {
    const user = userEvent.setup();
    const { mock } = renderApp("/entrar", { authenticated: false });
    await user.type(await screen.findByLabelText("E-mail"), "teste@neka.local");
    await user.type(await screen.findByLabelText("Senha"), "senha-segura-123");
    await user.click(await screen.findByRole("button", { name: "Entrar" }));
    expect(mock.auth.signInWithPassword).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole("region", { name: "Resumo do escritório" }),
    ).toBeInTheDocument();
  });

  it("exige aceite dos documentos antes de criar a conta", async () => {
    const user = userEvent.setup();
    const { mock } = renderApp("/cadastro", { authenticated: false });
    await user.type(
      await screen.findByLabelText("Nome completo"),
      "Pessoa Teste",
    );
    await user.type(
      await screen.findByLabelText("E-mail"),
      "pessoa@exemplo.com",
    );
    await user.type(await screen.findByLabelText("Senha"), "senha-segura-123");
    await user.type(
      await screen.findByLabelText("Confirme sua senha"),
      "senha-segura-123",
    );
    await user.click(
      await screen.findByRole("button", { name: "Criar conta" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "aceitar os termos",
    );
    expect(mock.auth.signUp).not.toHaveBeenCalled();
  });

  it("apresenta confirmação quando o cadastro exige validação do e-mail", async () => {
    const user = userEvent.setup();
    const { mock } = renderApp("/cadastro", { authenticated: false });
    await user.type(
      await screen.findByLabelText("Nome completo"),
      "Pessoa Teste",
    );
    await user.type(
      await screen.findByLabelText("E-mail"),
      "pessoa@exemplo.com",
    );
    await user.type(await screen.findByLabelText("Senha"), "senha-segura-123");
    await user.type(
      await screen.findByLabelText("Confirme sua senha"),
      "senha-segura-123",
    );
    await user.click(await screen.findByRole("checkbox"));
    await user.click(
      await screen.findByRole("button", { name: "Criar conta" }),
    );
    expect(mock.auth.signUp).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole("heading", {
        name: "Confira sua caixa de entrada",
      }),
    ).toBeInTheDocument();
  });

  it("apresenta mensagem segura para credenciais inválidas", async () => {
    const user = userEvent.setup();
    const { mock } = renderApp("/entrar", { authenticated: false });
    mock.auth.signInWithPassword.mockResolvedValueOnce({
      error: new Error("Invalid login credentials"),
    });
    await user.type(await screen.findByLabelText("E-mail"), "teste@neka.local");
    await user.type(await screen.findByLabelText("Senha"), "senha-incorreta");
    await user.click(await screen.findByRole("button", { name: "Entrar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "E-mail ou senha incorretos",
    );
  });

  it("processa callback com sessão já reconhecida pelo SDK", async () => {
    renderApp("/auth/callback", { authenticated: true, hasOrganization: true });
    expect(
      await screen.findByRole("region", { name: "Resumo do escritório" }),
    ).toBeInTheDocument();
  });

  it("solicita recuperação de senha sem revelar se a conta existe", async () => {
    const user = userEvent.setup();
    const { mock } = renderApp("/recuperar-senha", { authenticated: false });
    await user.type(
      await screen.findByLabelText("E-mail"),
      "pessoa@exemplo.com",
    );
    await user.click(
      await screen.findByRole("button", { name: "Enviar instruções" }),
    );
    expect(mock.auth.resetPasswordForEmail).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Se houver uma conta associada",
    );
  });

  it("não permite redefinir senha sem uma sessão de recuperação válida", async () => {
    renderApp("/redefinir-senha", { authenticated: false });
    expect(
      await screen.findByRole("heading", { name: "Link indisponível" }),
    ).toBeInTheDocument();
  });

  it("não usa uma sessão comum como autorização para redefinir senha", async () => {
    renderApp("/redefinir-senha", { authenticated: true });
    expect(
      await screen.findByRole("heading", { name: "Link indisponível" }),
    ).toBeInTheDocument();
  });

  it("permite atualizar a senha com um evento válido de recuperação", async () => {
    const user = userEvent.setup();
    const { mock } = renderApp("/redefinir-senha", {
      authenticated: true,
      passwordRecovery: true,
    });
    await user.type(
      await screen.findByLabelText("Nova senha"),
      "senha-nova-123",
    );
    await user.type(
      await screen.findByLabelText("Confirme a nova senha"),
      "senha-nova-123",
    );
    await user.click(
      await screen.findByRole("button", { name: "Redefinir senha" }),
    );
    expect(mock.auth.updateUser).toHaveBeenCalledWith({
      password: "senha-nova-123",
    });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "senha foi atualizada",
    );
  });
});
