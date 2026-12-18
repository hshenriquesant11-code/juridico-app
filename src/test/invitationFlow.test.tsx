import { act, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderApp } from "./renderApp";
import { resetOperationalFixtures } from "./operationalRepositoryMock";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("../lib/supabase/client", () => ({
  supabase: { rpc },
  isSupabaseConfigured: true,
}));
vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);

const token = "a".repeat(64);
const invite = "/convite/aceitar?token=" + token;
const office = { id: "org-new", name: "Escritório Beta", role: "lawyer" };
const selectionKey = "neka.active-organization.user-test-001";

beforeEach(() => {
  window.localStorage.clear();
  resetOperationalFixtures();
  rpc.mockReset();
});
afterEach(() => vi.restoreAllMocks());

describe("convites de equipe", () => {
  it("mantém o convite no cadastro e no login sem enviar o token ao provedor", async () => {
    const user = userEvent.setup();
    const { router, mock } = renderApp(invite + "&extra=ignorar", {
      authenticated: false,
    });
    await user.click(
      await screen.findByRole("link", { name: "Criar uma conta" }),
    );
    expect(mock.auth.mfa.getAuthenticatorAssuranceLevel).not.toHaveBeenCalled();
    expect(router.state.location.search).toBe("");
    await user.type(
      await screen.findByLabelText("Nome completo"),
      "Pessoa Teste",
    );
    await user.type(screen.getByLabelText("E-mail"), mock.user.email!);
    await user.type(screen.getByLabelText("Senha"), "Caderno!Vento39");
    await user.type(
      screen.getByLabelText("Confirme sua senha"),
      "Caderno!Vento39",
    );
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Criar conta" }));
    await user.click(
      await screen.findByRole("link", { name: "Voltar para o login" }),
    );
    expect(JSON.stringify(mock.auth.signUp.mock.calls)).not.toContain(token);
    await user.type(await screen.findByLabelText("E-mail"), mock.user.email!);
    await user.type(screen.getByLabelText("Senha"), "Caderno!Vento39");
    await user.click(screen.getByRole("button", { name: "Entrar" }));
    expect(
      await screen.findByRole("button", { name: "Aceitar convite" }),
    ).toBeEnabled();
    expect(router.state.location.pathname + router.state.location.search).toBe(
      invite,
    );
    expect(
      JSON.stringify(mock.auth.signInWithPassword.mock.calls),
    ).not.toContain(token);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("libera o aceite somente depois de verificar o segundo fator", async () => {
    const user = userEvent.setup();
    const { mock } = renderApp(invite);
    const assurance = mock.auth.mfa.getAuthenticatorAssuranceLevel;
    assurance.mockResolvedValue({
      data: { currentLevel: "aal1", nextLevel: "aal2" },
      error: null,
    });
    Object.assign(mock.auth.mfa, {
      listFactors: async () => ({
        data: { totp: [{ id: "factor", status: "verified" }] },
        error: null,
      }),
      challengeAndVerify: async () => {
        assurance.mockResolvedValue({
          data: { currentLevel: "aal2", nextLevel: "aal2" },
          error: null,
        });
        return { error: null };
      },
    });
    await user.click(
      await screen.findByRole("button", { name: "Confirmar com autenticador" }),
    );
    expect(
      screen.queryByRole("button", { name: "Aceitar convite" }),
    ).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    await user.type(
      await screen.findByLabelText("Código de seis dígitos"),
      "123456",
    );
    await user.click(screen.getByRole("button", { name: "Confirmar código" }));
    expect(
      await screen.findByRole("button", { name: "Aceitar convite" }),
    ).toBeEnabled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("volta ao convite quando o cadastro recebe uma sessão na mesma aba", async () => {
    const user = userEvent.setup();
    const { router, mock } = renderApp(invite, {
      authenticated: false,
      hasOrganization: false,
    });
    await user.click(
      await screen.findByRole("link", { name: "Entrar para aceitar convite" }),
    );
    await user.click(await screen.findByRole("link", { name: "Criar conta" }));
    await screen.findByRole("heading", { name: "Crie sua conta" });
    await act(async () => {
      await mock.auth.signInWithPassword();
    });
    expect(
      await screen.findByRole("button", { name: "Aceitar convite" }),
    ).toBeEnabled();
    expect(router.state.location.pathname + router.state.location.search).toBe(
      invite,
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it("descarta um retorno que vira caminho externo após normalização", async () => {
    const { router } = renderApp("/");
    await screen.findByRole("region", { name: "Resumo do escritório" });
    await act(async () => {
      await router.navigate("/entrar", {
        state: { from: { pathname: "/convite/..//example.org" } },
      });
    });
    await screen.findByRole("region", { name: "Resumo do escritório" });
    expect(router.state.location.pathname).toBe("/");
  });

  it.each([true, false])(
    "atualiza os vínculos em cache e abre o escritório aceito, armazenamento disponível: %s",
    async (storage) => {
      const user = userEvent.setup();
      const { mock, router } = renderApp("/");
      await screen.findByRole("region", { name: "Resumo do escritório" });
      await act(async () => {
        await router.navigate(invite);
      });
      const removeQueries = vi.spyOn(QueryClient.prototype, "removeQueries");
      if (!storage)
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
          throw new Error("Armazenamento bloqueado");
        });
      rpc.mockImplementationOnce(async () => {
        mock.state.organizations.push(office);
        return { data: office.id, error: null };
      });
      await user.click(
        await screen.findByRole("button", { name: "Aceitar convite" }),
      );
      const open = await screen.findByRole("button", { name: "Acessar NEKA" });
      expect(removeQueries).toHaveBeenCalledWith({
        queryKey: ["organization-context", mock.user.id],
        exact: true,
        type: "inactive",
      });
      await user.click(open);
      expect(rpc).toHaveBeenCalledWith("accept_organization_invitation", {
        p_token: token,
      });
      expect(
        await screen.findByText(office.name, { selector: ".breadcrumb span" }),
      ).toBeVisible();
      if (storage)
        expect(window.localStorage.getItem(selectionKey)).toBe(office.id);
      expect(router.state.location.search).toBe("");
    },
  );

  it("não troca o escritório quando o e-mail do convite é diferente", async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(selectionKey, "org-original");
    rpc.mockResolvedValueOnce({
      data: null,
      error: new Error("Convite para outro e-mail"),
    });
    renderApp(invite);
    await user.click(
      await screen.findByRole("button", { name: "Aceitar convite" }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "outro endereço",
    );
    expect(window.localStorage.getItem(selectionKey)).toBe("org-original");
  });

  it("remove o link exibido somente quando o convite correspondente é revogado", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const invitation = {
      id: "new",
      email: "pessoa@example.org",
      status: "pending",
      role: "lawyer",
      expires_at: "2030-01-01T00:00:00Z",
    };
    let pending = [{ ...invitation, id: "other", email: "outra@example.org" }];
    rpc.mockImplementation(async (name, args) => {
      if (name === "list_organization_invitations") return { data: pending };
      if (name === "create_organization_invitation") {
        pending = [...pending, invitation];
        return { data: { ...invitation, invitation_id: invitation.id, token } };
      }
      if (name === "revoke_organization_invitation")
        pending = pending.filter((item) => item.id !== args.p_invitation_id);
      return { data: [] };
    });
    renderApp("/configuracoes");
    await user.type(
      await screen.findByLabelText("E-mail do colaborador"),
      invitation.email,
    );
    await user.click(screen.getByRole("button", { name: "Gerar convite" }));
    const link = await screen.findByLabelText("Link do convite");
    for (const email of ["outra@example.org", invitation.email]) {
      const row = (await screen.findByText(email)).closest("article")!;
      expect(link).toBeVisible();
      await user.click(within(row).getByRole("button", { name: "Revogar" }));
      await waitFor(() => expect(row).not.toBeInTheDocument());
    }
    expect(link).not.toBeInTheDocument();
  });
});
