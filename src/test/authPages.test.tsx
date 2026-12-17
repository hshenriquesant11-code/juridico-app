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
    await user.type(await screen.findByLabelText("Senha"), "antiga-123");
    await user.click(await screen.findByRole("button", { name: "Entrar" }));
    expect(mock.auth.signInWithPassword).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole("region", { name: "Resumo do escritório" }),
    ).toBeInTheDocument();
  });

  it("barra uma senha curta no cadastro antes de enviar ao provedor", async () => {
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
    const field = await screen.findByLabelText("Senha");
    expect(field).toHaveAccessibleDescription(/15 caracteres/);
    await user.type(field, "Sol!2345678901");
    await user.type(
      await screen.findByLabelText("Confirme sua senha"),
      "Sol!2345678901",
    );
    await user.click(await screen.findByRole("checkbox"));
    await user.click(
      await screen.findByRole("button", { name: "Criar conta" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(/15 caracteres/);
    expect(mock.auth.signUp).not.toHaveBeenCalled();
  });
  it.each([
    ["Sol!2345678901", "15 caracteres"],
    ["caderno!vento39", "maiúscula"],
    ["CADERNO!VENTO39", "minúscula"],
    ["Caderno!VentoAr", "número"],
    ["Caderno1Vento39", "símbolo"],
  ])(
    "orienta na recuperação sem enviar a senha inválida, cenário %#",
    async (password, hint) => {
      const user = userEvent.setup();
      const { mock } = renderApp("/redefinir-senha", {
        authenticated: true,
        passwordRecovery: true,
      });
      await user.type(await screen.findByLabelText("Nova senha"), password);
      await user.type(
        await screen.findByLabelText("Confirme a nova senha"),
        password,
      );
      await user.click(
        await screen.findByRole("button", { name: "Redefinir senha" }),
      );
      expect(await screen.findByRole("alert")).toHaveTextContent(hint);
      expect(mock.auth.updateUser).not.toHaveBeenCalled();
    },
  );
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
    await user.type(await screen.findByLabelText("Senha"), "Caderno!Vento39");
    await user.type(
      await screen.findByLabelText("Confirme sua senha"),
      "Caderno!Vento39",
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
    await user.type(await screen.findByLabelText("Senha"), "Caderno!Vento39");
    await user.type(
      await screen.findByLabelText("Confirme sua senha"),
      "Caderno!Vento39",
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
      "Rio!Janeiro.123",
    );
    await user.type(
      await screen.findByLabelText("Confirme a nova senha"),
      "Rio!Janeiro.123",
    );
    await user.click(
      await screen.findByRole("button", { name: "Redefinir senha" }),
    );
    expect(mock.auth.updateUser).toHaveBeenCalledWith({
      password: "Rio!Janeiro.123",
    });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "senha foi atualizada",
    );
  });
});
