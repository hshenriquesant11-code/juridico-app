import { act, screen, waitFor, within } from "@testing-library/react";
import { QueryClient } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderApp } from "./renderApp";
import { resetOperationalFixtures } from "./operationalRepositoryMock";

const rpc = vi.hoisted(() => vi.fn());
const invoke = vi.hoisted(() => vi.fn());
vi.mock("../lib/supabase/client", () => ({
  supabase: { rpc, functions: { invoke } },
  isSupabaseConfigured: true,
}));
vi.mock(
  "../repositories/operationalRepository",
  () => import("./operationalRepositoryMock"),
);

vi.mock("../features/auth/checkBreach", () => ({
  checkBreach: vi.fn().mockResolvedValue(null),
}));
const token = "a".repeat(64);
const invite = "/convite/aceitar?token=" + token;
const emailInvite = "/convite/aceitar#token=" + token;
const invitation = {
  id: "new",
  email: "pessoa@example.org",
  status: "pending",
  role: "lawyer",
  expires_at: "2030-01-01T00:00:00Z",
  created_at: "2029-12-25T00:00:00Z",
};
const created = { ...invitation, invitation_id: invitation.id, token };
const office = { id: "org-new", name: "Escritório Beta", role: "lawyer" };
const selectionKey = "neka.active-organization.user-test-001";

beforeEach(() => {
  window.localStorage.clear();
  resetOperationalFixtures();
  rpc.mockReset();
  invoke.mockReset().mockResolvedValue({ data: { status: "sent" } });
});
afterEach(() => vi.restoreAllMocks());

describe("convites de equipe", () => {
  it.each([invite, emailInvite])(
    "mantém o convite no cadastro e no login sem enviar o token ao provedor (%#)",
    async (path) => {
      const user = userEvent.setup();
      const { router, mock } = renderApp(path + "&extra=ignorar", {
        authenticated: false,
      });
      await user.click(
        await screen.findByRole("link", { name: "Criar uma conta" }),
      );
      expect(
        mock.auth.mfa.getAuthenticatorAssuranceLevel,
      ).not.toHaveBeenCalled();
      expect(router.state.location.search).toBe("");
      expect(router.state.location.hash).toBe("");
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
      expect(
        router.state.location.pathname +
          router.state.location.search +
          router.state.location.hash,
      ).toBe(path);
      expect(
        JSON.stringify(mock.auth.signInWithPassword.mock.calls),
      ).not.toContain(token);
      expect(rpc).not.toHaveBeenCalled();
    },
  );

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

  it("usa o token do fragmento para o aceite e só envia após confirmação", async () => {
    const user = userEvent.setup();
    rpc.mockResolvedValueOnce({ data: office.id });
    renderApp(emailInvite);
    const accept = await screen.findByRole("button", {
      name: "Aceitar convite",
    });
    expect(rpc).not.toHaveBeenCalled();
    await user.click(accept);
    expect(await screen.findByText("Convite aceito!")).toBeVisible();
    expect(rpc).toHaveBeenCalledWith("accept_organization_invitation", {
      p_token: token,
    });
    expect(invoke).not.toHaveBeenCalled();
  });

  it("remove o link exibido somente quando o convite correspondente é revogado", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    let pending = [{ ...invitation, id: "other", email: "outra@example.org" }];
    rpc.mockImplementation(async (name, args) => {
      if (name === "list_organization_invitations") return { data: pending };
      if (name === "create_organization_invitation") {
        pending = [...pending, invitation];
        return { data: created };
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
    await user.click(
      screen.getByRole("button", { name: "Convidar por e-mail" }),
    );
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

describe("envio automático de convites", () => {
  beforeEach(() => {
    rpc.mockImplementation(async (name) =>
      name === "create_organization_invitation"
        ? { data: created }
        : { data: [] },
    );
  });

  async function submit() {
    const user = userEvent.setup();
    renderApp("/configuracoes");
    await user.click(await screen.findByLabelText("E-mail do colaborador"));
    await user.paste(invitation.email.toUpperCase());
    await user.click(
      screen.getByRole("button", { name: "Convidar por e-mail" }),
    );
  }

  it("envia só o id e o token uma vez, bloqueia cliques repetidos e permite cópia durante o envio", async () => {
    const user = userEvent.setup();
    let complete!: (response: unknown) => void;
    invoke.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    renderApp("/configuracoes");
    await user.type(
      await screen.findByLabelText("E-mail do colaborador"),
      invitation.email.toUpperCase(),
    );
    const button = screen.getByRole("button", { name: "Convidar por e-mail" });
    await user.dblClick(button);
    expect(button).toBeDisabled();
    expect(
      rpc.mock.calls.filter(
        ([name]) => name === "create_organization_invitation",
      ),
    ).toEqual([
      [
        "create_organization_invitation",
        {
          p_organization_id: "org-test-001",
          p_email: invitation.email,
          p_role: "lawyer",
        },
      ],
    ]);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("send-team-invite", {
      body: { invitation_id: invitation.id, token },
      timeout: expect.any(Number),
    });
    expect(await screen.findByLabelText("Link do convite")).toHaveValue(
      window.location.origin + emailInvite,
    );
    await user.click(screen.getByRole("button", { name: "Copiar link" }));
    expect(await navigator.clipboard.readText()).toBe(
      window.location.origin + emailInvite,
    );
    await act(async () => complete({ data: { status: "sent" } }));
    expect(await screen.findByText(/E-mail aceito para envio/)).toBeVisible();
    expect(button).toBeEnabled();
    expect(JSON.stringify(window.localStorage)).not.toContain(token);
    expect(JSON.stringify(window.sessionStorage)).not.toContain(token);
  });

  it.each([
    ["failed", "Falha no envio"],
    ["unavailable", "Falha no envio"],
    ["limited", "Limite de envios"],
    ["duplicate", "sem confirmação"],
    ["unknown", "sem confirmação"],
    ["network", "sem confirmação"],
    ["http", "sem confirmação"],
  ])(
    "preserva o link e evita novo envio automático em caso de %s",
    async (status, message) => {
      if (status === "network")
        invoke.mockRejectedValueOnce(new Error("conexão perdida"));
      else if (status === "http")
        invoke.mockResolvedValueOnce({ error: new Error("erro interno") });
      else invoke.mockResolvedValueOnce({ data: { status } });
      await submit();
      expect(await screen.findByText(new RegExp(message))).toBeVisible();
      expect(screen.getByLabelText("Link do convite")).toHaveValue(
        window.location.origin + emailInvite,
      );
      expect(screen.getByRole("button", { name: "Copiar link" })).toBeEnabled();
      expect(invoke).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(/E-mail aceito para envio/)).toBeNull();
    },
  );

  it("não tenta envio sem autorização para criar o convite", async () => {
    rpc.mockImplementation(async (name) =>
      name === "create_organization_invitation"
        ? { error: new Error("Sem autorização para convidar.") }
        : { data: [] },
    );
    await submit();
    expect(
      await screen.findByText("Sem autorização para convidar."),
    ).toBeVisible();
    expect(invoke).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Link do convite")).toBeNull();
  });

  it("mostra os estados de envio e aceite separados e só reemite após a confirmação", async () => {
    const user = userEvent.setup();
    const confirm = vi
      .spyOn(window, "confirm")
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);
    rpc.mockImplementation(async (name) => {
      if (name === "list_organization_invitations")
        return { data: [{ ...invitation, id: "prior", role: "collaborator" }] };
      if (name === "list_team_invitation_emails")
        return { data: [{ invitation_id: "prior", email_status: "failed" }] };
      if (name === "create_organization_invitation") return { data: created };
      return { data: [] };
    });
    renderApp("/configuracoes");
    expect(await screen.findByText("Falha no envio do e-mail")).toBeVisible();
    expect(screen.getByText("Colaborador · Pendente")).toBeVisible();
    const resend = screen.getByRole("button", { name: "Reenviar" });
    await user.click(resend);
    expect(confirm).toHaveBeenCalledWith(
      expect.stringMatching(/link anterior.*limite/i),
    );
    expect(
      rpc.mock.calls.some(
        ([name]) => name === "create_organization_invitation",
      ),
    ).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
    await user.click(resend);
    expect(await screen.findByLabelText("Link do convite")).toBeVisible();
    expect(rpc).toHaveBeenCalledWith("create_organization_invitation", {
      p_organization_id: "org-test-001",
      p_email: invitation.email,
      p_role: "collaborator",
    });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke.mock.calls[0][1].body).toEqual({
      invitation_id: "new",
      token,
    });
  });

  it("mantém a lista quando o histórico de envio falha e respeita os limites de administrador", async () => {
    rpc.mockImplementation(async (name) => {
      if (name === "list_organization_invitations")
        return {
          data: [
            { ...invitation, role: "admin" },
            {
              ...invitation,
              id: "prior",
              status: "revoked",
              email: "outra@example.org",
            },
          ],
        };
      if (name === "list_team_invitation_emails")
        return { error: new Error("histórico indisponível") };
      return { data: [] };
    });
    renderApp("/configuracoes", {
      organizations: [{ ...office, role: "admin" }],
    });
    expect(await screen.findByText(invitation.email)).toBeVisible();
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith("list_team_invitation_emails", {
        p_organization_id: office.id,
      }),
    );
    expect(
      await screen.findByText("Histórico de envio indisponível"),
    ).toBeVisible();
    expect(screen.getByText("Administrador · Pendente")).toBeVisible();
    expect(screen.getByText("Advogado · Revogado")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Reenviar" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Revogar" })).toBeNull();
    expect(screen.queryByRole("option", { name: "Administrador" })).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("limpa o link e o formulário ao trocar de escritório, inclusive ao voltar", async () => {
    const user = userEvent.setup();
    renderApp("/configuracoes", {
      organizations: [
        { id: "org-alpha", name: "Escritório Alfa", role: "owner" },
        { ...office, role: "owner" },
      ],
    });
    await user.type(
      await screen.findByLabelText("E-mail do colaborador"),
      invitation.email,
    );
    await user.click(
      screen.getByRole("button", { name: "Convidar por e-mail" }),
    );
    expect(await screen.findByText(/E-mail aceito para envio/)).toBeVisible();
    await user.type(screen.getByLabelText("E-mail do colaborador"), "rascunho");
    for (const name of [office.name, "Escritório Alfa"]) {
      await user.click(
        screen.getByRole("button", { name: "Selecionar escritório" }),
      );
      await user.click(screen.getByRole("button", { name: new RegExp(name) }));
      await screen.findByText(name, { selector: ".breadcrumb span" });
      expect(await screen.findByLabelText("E-mail do colaborador")).toHaveValue(
        "",
      );
      expect(screen.queryByLabelText("Link do convite")).toBeNull();
      expect(screen.queryByText(/E-mail aceito para envio/)).toBeNull();
    }
  });
});
