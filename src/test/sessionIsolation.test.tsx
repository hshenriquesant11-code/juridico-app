import { act, render, screen, waitFor } from "@testing-library/react";
import {
  useQueryClient,
  type QueryClient,
  focusManager,
} from "@tanstack/react-query";
import { StrictMode, useEffect } from "react";
import { expect, it, vi } from "vitest";
import type { Session } from "@supabase/supabase-js";
import { AppProviders } from "../app/providers/AppProviders";
import { useAuth } from "../app/providers/useAuth";
import { createTestSupabaseClient } from "./mockSupabase";
import { renderApp } from "./renderApp";

it("isola cache e respostas tardias ao mudar de conta dentro do mesmo escritório", async () => {
  const { auth, client } = createTestSupabaseClient();
  const contexts = new Map<string, QueryClient>();
  function Probe() {
    const cache = useQueryClient();
    const id = useAuth().user?.id ?? "guest";
    useEffect(() => {
      contexts.set(id, cache);
    }, [id, cache]);
    return <span>{id}</span>;
  }
  const listener = vi.spyOn(auth, "onAuthStateChange");
  render(
    <StrictMode>
      <AppProviders authClient={client}>
        <Probe />
      </AppProviders>
    </StrictMode>,
  );
  await screen.findByText("user-test-001");
  const first = contexts.get("user-test-001")!;
  first.setQueryData(["clients", "office"], ["Registro A"]);
  let finish!: (s: string) => void;
  const pending = first
    .fetchQuery({
      queryKey: ["docs", "office"],
      queryFn: () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    })
    .catch(() => undefined);
  const send = listener.mock.calls.at(-1)![0]!;
  await act(async () => {
    send("SIGNED_IN", { user: { id: "second" } } as Session);
  });
  const second = contexts.get("second")!;
  expect(second).not.toBe(first);
  finish("Anexo A");
  await pending;
  expect(first.getQueryCache().getAll()).toHaveLength(0);
  expect(second.getQueryData(["clients", "office"])).toBeUndefined();
  expect(second.getQueryData(["docs", "office"])).toBeUndefined();
  second.setQueryData(["clients", "office"], ["Registro B"]);
  await act(async () => {
    send("SIGNED_OUT", null);
  });
  expect(second.getQueryCache().getAll()).toHaveLength(0);
  expect(contexts.get("guest")!.getQueryCache().getAll()).toHaveLength(0);
});

it("uma resposta de inicialização atrasada não reabre a sessão encerrada", async () => {
  const { auth, client } = createTestSupabaseClient();
  const listener = vi.spyOn(auth, "onAuthStateChange");
  const original = await auth.getSession();
  let finish!: () => void;
  vi.spyOn(auth, "getSession").mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(original);
      }),
  );
  function Probe() {
    const { user, loading } = useAuth();
    return <span>{loading ? "Verificando" : (user?.id ?? "Sem sessão")}</span>;
  }
  render(
    <AppProviders authClient={client}>
      <Probe />
    </AppProviders>,
  );
  expect(screen.getByText("Verificando")).toBeVisible();
  await act(async () => {
    listener.mock.calls[0][0]!("SIGNED_OUT", null);
    finish();
  });
  expect(screen.getByText("Sem sessão")).toBeVisible();
});

it("revalida o papel ao voltar à aba e oculta o que foi revogado", async () => {
  const { mock } = renderApp("/ajuda", { sections: ["tarefas"] });
  await screen.findByRole("link", { name: "Financeiro" });
  mock.state.organizations[0] = {
    ...mock.state.organizations[0],
    role: "collaborator",
  };
  try {
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() =>
      expect(screen.queryByRole("link", { name: "Financeiro" })).toBeNull(),
    );
    await screen.findByRole("link", { name: "Tarefas" });
    expect(screen.queryByRole("link", { name: "Clientes" })).toBeNull();
  } finally {
    focusManager.setFocused(undefined);
  }
});
