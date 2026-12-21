import { Profiler } from "react";
import { MemoryRouter } from "react-router-dom";
import {
  act,
  render,
  screen,
  fireEvent,
  waitFor,
} from "@testing-library/react";
import {
  focusManager,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AppProviders } from "../app/providers/AppProviders";
import { OrganizationProvider } from "../app/providers/OrganizationProvider";
import { useOrganization } from "../app/providers/OrganizationContext";
import { useSections } from "../app/providers/useSections";
import { useAuth } from "../app/providers/useAuth";
import { createTestSupabaseClient } from "./mockSupabase";
import { renderApp } from "./renderApp";

const alpha = { id: "org-alpha", name: "Escritório A", role: "owner" };
const beta = { id: "org-beta", name: "Escritório B", role: "collaborator" };
const secret = "Cliente Alfa · R$ 7.263,15 · 41 tarefas";

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  focusManager.setFocused(undefined);
  vi.restoreAllMocks();
});

async function resumeTab() {
  await act(async () => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
}

// Prova com os provedores reais e uma resposta sintética que só chega DEPOIS
// da alteração de acesso. O servidor fictício ignora o cancelamento de propósito.
function fixture(organizations = [alpha, beta], sections = ["tarefas"]) {
  const options = { organizations, sections, subscriptionActive: true };
  const mock = createTestSupabaseClient(options);
  const listener = vi.spyOn(mock.auth, "onAuthStateChange");
  let release!: (value: string) => void;
  const delayed = new Promise<string>((resolve) => {
    release = resolve;
  });
  const requests = vi.fn();
  const frames: string[] = [];
  let initialCache: QueryClient | undefined;
  function Brief() {
    const cache = useQueryClient();
    const { organization, selectOrganization, subscriptionStatus } =
      useOrganization();
    const { can, loading } = useSections();
    const user = useAuth().user;
    const restricted = !can("financeiro") && !can("clientes");
    const ready = !loading && subscriptionStatus === "active";
    const summary = useQuery({
      queryKey: ["summary", organization?.id],
      enabled: ready,
      queryFn: async () => {
        requests(organization?.id);
        if (!initialCache) {
          initialCache = cache;
          return delayed;
        }
        return restricted ? "Somente tarefas" : "Acesso atualizado";
      },
    });
    return (
      <>
        <button onClick={() => selectOrganization(beta.id)}>Trocar</button>
        <div>
          {user?.id} · {organization?.name}
        </div>
        <input aria-label="Rascunho" />
        {ready && <p>{summary.data ?? "Consultando"}</p>}
      </>
    );
  }
  // O Profiler lê a árvore após cada commit, inclusive renderizações transitórias.
  render(
    <AppProviders authClient={mock.client}>
      <MemoryRouter>
        <OrganizationProvider>
          <Profiler
            id="resumo"
            onRender={() => frames.push(document.body.textContent ?? "")}
          >
            <Brief />
          </Profiler>
        </OrganizationProvider>
      </MemoryRouter>
    </AppProviders>,
  );
  return {
    options,
    mock,
    requests,
    async finishOldRequest() {
      await act(async () => {
        release(secret);
        await delayed;
      });
      expect(initialCache?.getQueryCache().getAll()).toHaveLength(0);
      expect(frames.join("\n")).not.toMatch(
        /Cliente Alfa|7\.263,15|41 tarefas/,
      );
      expect(document.body).not.toHaveTextContent(secret);
    },
    async changeUser(id: string) {
      await act(async () => {
        listener.mock.calls.at(-1)![0]!("SIGNED_IN", {
          user: { id },
        } as Session);
      });
    },
  };
}

it.each(["manual", "vínculo removido"])(
  "descarta o resumo A após ir para B (%s)",
  async (mode) => {
    const harness = fixture();
    await screen.findByText("Consultando");
    if (mode === "manual") fireEvent.click(screen.getByText("Trocar"));
    else {
      harness.mock.state.organizations = [beta];
      await resumeTab();
    }
    await screen.findByText("Somente tarefas");
    expect(screen.getByText(/Escritório B/)).toBeVisible();
    await harness.finishOldRequest();
    expect(screen.getByText("Somente tarefas")).toBeVisible();
  },
);

it("isola contas exclusivas de A e B mesmo quando o login muda durante a consulta", async () => {
  const h = fixture([alpha]);
  await screen.findByText("Consultando");
  h.mock.state.organizations = [beta];
  await h.changeUser("exclusiva-b");
  await screen.findByText("Somente tarefas");
  expect(screen.getByText("exclusiva-b · Escritório B")).toBeVisible();
  await h.finishOldRequest();
});

it("preserva o rascunho ao revalidar as mesmas seções e descarta o resumo após revogação", async () => {
  const h = fixture([beta], ["clientes", "tarefas"]);
  await screen.findByText("Consultando");
  const field = screen.getByLabelText("Rascunho");
  fireEvent.change(field, { target: { value: "em edição" } });
  h.options.sections = ["tarefas", "clientes"];
  const rpc = vi.mocked(h.mock.client.rpc);
  rpc.mockClear();
  await resumeTab();
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith("office_sections", { p_org: beta.id }),
  );
  expect(screen.getByLabelText("Rascunho")).toHaveValue("em edição");
  expect(h.requests).toHaveBeenCalledTimes(1);
  h.options.sections = ["tarefas"];
  await resumeTab();
  await screen.findByText("Somente tarefas");
  expect(screen.getByLabelText("Rascunho")).toHaveValue("");
  await h.finishOldRequest();
});

it("remove a soma financeira e impede voltar pelo link antigo após perder o papel de gestor", async () => {
  const { mock, router } = renderApp("/financeiro?mes=2026-12", {
    organizations: [alpha],
    sections: ["tarefas"],
  });
  const from = mock.client.from.bind(mock.client);
  const abortSignal = vi.fn(async (signal: AbortSignal) => {
    signal.throwIfAborted();
    return {
      error: null,
      data: [
        {
          id: "entry",
          description: "Honorário Alfa",
          amount_minor: 726315,
          kind: "fee",
          settled: false,
          due_on: "2026-12-21",
          installment: 1,
          installments: 1,
        },
      ],
    };
  });
  const ledger = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: vi.fn().mockReturnThis(),
    abortSignal,
  };
  Object.assign(mock.client, {
    from: (table: string) =>
      table === "finance_entries" ? ledger : from(table),
  });
  await screen.findByText("Honorário Alfa");
  expect(document.body).toHaveTextContent("7.263,15");
  expect(ledger.eq).toHaveBeenCalledWith("organization_id", alpha.id);
  expect(ledger.gte).toHaveBeenCalledWith("due_on", "2026-12-01");
  expect(ledger.lt).toHaveBeenCalledWith("due_on", "2027-01-01");
  expect(ledger.range).toHaveBeenCalledWith(0, 499);
  expect(abortSignal).toHaveBeenCalled();
  mock.state.organizations = [{ ...alpha, role: "lawyer" }];
  await resumeTab();
  await screen.findByRole("heading", { name: "Seção restrita" });
  expect(document.body).not.toHaveTextContent(/Honorário Alfa|7\.263,15/);
  const calls = ledger.select.mock.calls.length;
  await act(async () => {
    await router.navigate("/financeiro?origem=lembrete");
  });
  expect(document.body).not.toHaveTextContent(/Honorário Alfa|7\.263,15/);
  expect(screen.queryByRole("link", { name: "Financeiro" })).toBeNull();
  expect(ledger.select).toHaveBeenCalledTimes(calls);
});
