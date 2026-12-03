import { useContext, type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { Session, SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AuthProvider } from "../app/providers/AuthProvider";
import { AuthContext } from "../app/providers/auth-context";

function criarCliente(session: Session | null = null) {
  let authStateCallback:
    ((event: string, nextSession: Session | null) => void) | undefined;

  const unsubscribe = vi.fn();

  const auth = {
    onAuthStateChange: vi.fn((callback: typeof authStateCallback) => {
      authStateCallback = callback;

      return {
        data: {
          subscription: { unsubscribe },
        },
      };
    }),

    getSession: vi.fn().mockResolvedValue({
      data: { session },
      error: null,
    }),

    signInWithPassword: vi.fn().mockResolvedValue({
      error: null,
    }),

    signInWithOAuth: vi.fn().mockResolvedValue({
      error: null,
    }),

    signUp: vi.fn().mockResolvedValue({
      data: { session: null },
      error: null,
    }),

    resetPasswordForEmail: vi.fn().mockResolvedValue({
      error: null,
    }),

    updateUser: vi.fn().mockResolvedValue({
      error: null,
    }),

    signOut: vi.fn().mockResolvedValue({
      error: null,
    }),
  };

  const client = { auth } as unknown as SupabaseClient;

  return {
    client,
    auth,
    unsubscribe,

    emitirEvento(event: string, nextSession: Session | null) {
      authStateCallback?.(event, nextSession);
    },
  };
}

function renderAuth(client: SupabaseClient | null) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AuthProvider client={client}>{children}</AuthProvider>
  );

  return renderHook(() => useContext(AuthContext), {
    wrapper,
  });
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("AuthProvider", () => {
  it("inicializa sem cliente Supabase", () => {
    const { result } = renderAuth(null);

    expect(result.current?.isConfigured).toBe(false);
    expect(result.current?.loading).toBe(false);
    expect(result.current?.session).toBeNull();
    expect(result.current?.user).toBeNull();
  });

  it("carrega a sessão inicial do Supabase", async () => {
    const mock = criarCliente();

    const { result } = renderAuth(mock.client);

    await waitFor(() => {
      expect(result.current?.loading).toBe(false);
    });

    expect(mock.auth.getSession).toHaveBeenCalledTimes(1);
    expect(result.current?.isConfigured).toBe(true);
    expect(result.current?.initializationError).toBeNull();
  });

  it("registra o listener de autenticação", () => {
    const mock = criarCliente();

    renderAuth(mock.client);

    expect(mock.auth.onAuthStateChange).toHaveBeenCalledTimes(1);
  });

  it("atualiza a sessão quando ocorre um evento de autenticação", async () => {
    const mock = criarCliente();

    const { result } = renderAuth(mock.client);

    await waitFor(() => {
      expect(result.current?.loading).toBe(false);
    });

    const session = {
      user: { id: "user-123" },
    } as Session;

    act(() => {
      mock.emitirEvento("SIGNED_IN", session);
    });

    expect(result.current?.session).toBe(session);
    expect(result.current?.user).toBe(session.user);
    expect(result.current?.loading).toBe(false);
  });

  it("exibe erro quando não consegue verificar a sessão", async () => {
    const mock = criarCliente();

    mock.auth.getSession.mockResolvedValue({
      data: { session: null },
      error: new Error("Erro de sessão"),
    });

    const { result } = renderAuth(mock.client);

    await waitFor(() => {
      expect(result.current?.loading).toBe(false);
    });

    expect(result.current?.initializationError).toBe(
      "Não foi possível verificar sua sessão.",
    );
  });

  it("trata falha na inicialização da autenticação", async () => {
    const mock = criarCliente();

    mock.auth.getSession.mockRejectedValue(new Error("Falha de conexão"));

    const { result } = renderAuth(mock.client);

    await waitFor(() => {
      expect(result.current?.loading).toBe(false);
    });

    expect(result.current?.session).toBeNull();

    expect(result.current?.initializationError).toBe(
      "Não foi possível inicializar a autenticação.",
    );
  });

  it("reconhece uma sessão de recuperação de senha e limpa o estado no login normal", async () => {
    const mock = criarCliente();
    const { result } = renderAuth(mock.client);

    await waitFor(() => {
      expect(result.current?.loading).toBe(false);
    });

    act(() => {
      mock.emitirEvento("PASSWORD_RECOVERY", {
        user: { id: "user-123" },
      } as Session);
    });
    expect(result.current?.isPasswordRecovery).toBe(true);

    act(() => {
      mock.emitirEvento("SIGNED_IN", {
        user: { id: "user-123" },
      } as Session);
    });
    expect(result.current?.isPasswordRecovery).toBe(false);
  });

  it("faz login com email e senha removendo espaços do email", async () => {
    const mock = criarCliente();

    const { result } = renderAuth(mock.client);

    await act(async () => {
      await result.current?.signInWithPassword(
        " teste@email.com ",
        "senha-segura",
      );
    });

    expect(mock.auth.signInWithPassword).toHaveBeenCalledWith({
      email: "teste@email.com",
      password: "senha-segura",
    });
  });

  it("realiza login OAuth com URL de retorno correta", async () => {
    const mock = criarCliente();

    const { result } = renderAuth(mock.client);

    await act(async () => {
      await result.current?.signInWithOAuth("google");
    });

    expect(mock.auth.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: new URL(
          "/auth/callback",
          window.location.origin,
        ).toString(),
      },
    });
  });

  it("cadastra usuário com nome e email normalizados", async () => {
    const mock = criarCliente();

    const { result } = renderAuth(mock.client);

    let response: { needsEmailConfirmation: boolean } | undefined;

    await act(async () => {
      response = await result.current?.signUp(
        " Henrique Santos ",
        " henrique@email.com ",
        "senha-segura",
      );
    });

    expect(mock.auth.signUp).toHaveBeenCalledWith({
      email: "henrique@email.com",
      password: "senha-segura",
      options: expect.objectContaining({
        data: expect.objectContaining({
          full_name: "Henrique Santos",
          terms_accepted_at: expect.any(String),
        }),
        emailRedirectTo: new URL(
          "/auth/callback",
          window.location.origin,
        ).toString(),
      }),
    });

    expect(response).toEqual({
      needsEmailConfirmation: true,
    });
  });

  it("identifica quando o cadastro não exige confirmação por email", async () => {
    const mock = criarCliente();

    mock.auth.signUp.mockResolvedValue({
      data: {
        session: { user: { id: "user-123" } },
      },
      error: null,
    });

    const { result } = renderAuth(mock.client);

    let response: { needsEmailConfirmation: boolean } | undefined;

    await act(async () => {
      response = await result.current?.signUp(
        "Henrique Santos",
        "henrique@email.com",
        "senha-segura",
      );
    });

    expect(response?.needsEmailConfirmation).toBe(false);
  });

  it("envia solicitação de recuperação de senha", async () => {
    const mock = criarCliente();

    const { result } = renderAuth(mock.client);

    await act(async () => {
      await result.current?.sendPasswordReset(" henrique@email.com ");
    });

    expect(mock.auth.resetPasswordForEmail).toHaveBeenCalledWith(
      "henrique@email.com",
      {
        redirectTo: new URL(
          "/redefinir-senha?flow=recovery",
          window.location.origin,
        ).toString(),
      },
    );
  });

  it("atualiza a senha do usuário", async () => {
    const mock = criarCliente();

    const { result } = renderAuth(mock.client);

    await act(async () => {
      await result.current?.updatePassword("nova-senha-segura");
    });

    expect(mock.auth.updateUser).toHaveBeenCalledWith({
      password: "nova-senha-segura",
    });
  });

  it("realiza logout apenas na sessão local", async () => {
    const mock = criarCliente();

    const { result } = renderAuth(mock.client);

    await act(async () => {
      await result.current?.signOut();
    });

    expect(mock.auth.signOut).toHaveBeenCalledWith({
      scope: "local",
    });
  });

  it("propaga erros retornados pelos métodos de autenticação", async () => {
    const mock = criarCliente();
    const error = new Error("Credenciais inválidas");

    mock.auth.signInWithPassword.mockResolvedValue({
      error,
    });

    const { result } = renderAuth(mock.client);

    await expect(
      act(async () => {
        await result.current?.signInWithPassword(
          "teste@email.com",
          "senha-incorreta",
        );
      }),
    ).rejects.toThrow("Credenciais inválidas");
  });

  it("impede operações quando o Supabase não está configurado", async () => {
    const { result } = renderAuth(null);

    await expect(
      result.current?.signInWithPassword("teste@email.com", "senha"),
    ).rejects.toThrow(
      "Supabase não configurado. Verifique o arquivo .env.local.",
    );
  });

  it("remove o listener quando o componente é desmontado", async () => {
    const mock = criarCliente();

    const { result, unmount } = renderAuth(mock.client);

    await waitFor(() => {
      expect(result.current?.loading).toBe(false);
    });

    unmount();

    expect(mock.unsubscribe).toHaveBeenCalledTimes(1);
  });
});
