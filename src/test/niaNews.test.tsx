import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Nia from "../features/nia/Nia";

const db = vi.hoisted(() => ({
  from: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(),
  abortSignal: vi.fn(),
  insert: vi.fn(),
}));
vi.mock("../lib/supabase/client", () => ({ supabase: db }));
const can = vi.hoisted(() => vi.fn());
vi.mock("../app/providers/useSections", () => ({
  useSections: () => ({ can, manager: false }),
}));

const latest = "neka-2027-01-02";
const previous = "agenda-2026-12-21";
const read = {
  organization_id: "org-a",
  user_id: "user-a",
  release_id: latest,
};
const notice = { name: "Conhecer as novidades" };
const retry = { name: "Tentar novamente" };
const failure = {
  data: null,
  error: { code: "42501", message: "Detalhe interno" },
};
let client: QueryClient;

beforeEach(() => {
  vi.clearAllMocks();
  db.abortSignal.mockReset().mockResolvedValue({ data: [], error: null });
  db.insert.mockReset().mockResolvedValue({ error: null });
  can.mockImplementation((section: string) => section === "tarefas");
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
  });
});

afterEach(() => {
  client.clear();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

function mount(account = "user-a", org = "org-a") {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Nia account={account} org={org} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const button = (name: string) => screen.getByRole("button", { name });

it("mantém a ajuda disponível e só registra a versão atual ao abrir a Central", async () => {
  db.abortSignal.mockResolvedValue({
    data: [{ release_id: previous }],
    error: null,
  });
  const user = userEvent.setup();
  mount();
  await screen.findByRole("button", notice);
  expect(db.from).toHaveBeenCalledWith("nia_release_reads");
  expect(db.select).toHaveBeenCalledWith("release_id");
  expect(db.eq).toHaveBeenCalledWith("organization_id", "org-a");
  expect(db.eq).toHaveBeenCalledWith("user_id", "user-a");
  expect(db.abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
  expect(button("Resumo de hoje")).toBeEnabled();
  await user.click(button("Ajuda"));
  await user.click(button("Voltar"));
  expect(db.insert).not.toHaveBeenCalled();

  await user.click(await screen.findByRole("button", notice));
  expect(
    await screen.findByRole("heading", { name: "Central de Novidades" }),
  ).toBeVisible();
  await waitFor(() => expect(db.insert).toHaveBeenCalledWith(read));
  expect(screen.getByRole("link", { name: "Revisar acessos" })).toHaveAttribute(
    "href",
    "/configuracoes?aba=seguranca",
  );
  expect(
    screen.getByRole("link", { name: "Criar uma tarefa" }),
  ).toHaveAttribute("href", "/tarefas");
  expect(
    screen.queryByRole("link", { name: "Localizar documento" }),
  ).toBeNull();
  await user.click(button("Voltar"));
  expect(screen.queryByRole("button", notice)).toBeNull();
  await user.click(button("Novidades"));
  expect(await screen.findByText(/Agenda e tarefas/)).toBeVisible();
  expect(db.insert).toHaveBeenCalledTimes(1);
});

it("uma versão antiga pendente não reativa o aviso e pode ser lida pelo histórico", async () => {
  db.abortSignal.mockResolvedValue({
    data: [{ release_id: latest }],
    error: null,
  });
  const user = userEvent.setup();
  mount();
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.queryByRole("button", notice)).toBeNull();
  await user.click(button("Novidades"));
  expect(db.insert).not.toHaveBeenCalled();
  await user.click(
    await screen.findByRole("button", { name: /Agenda e tarefas/ }),
  );
  await waitFor(() =>
    expect(db.insert.mock.calls).toEqual([[{ ...read, release_id: previous }]]),
  );
});

it("filtra o histórico e os atalhos conforme as seções liberadas", async () => {
  can.mockImplementation((section: string) => section === "documentos");
  const user = userEvent.setup();
  mount();
  await user.click(await screen.findByRole("button", notice));
  expect(
    screen.getByRole("link", { name: "Localizar documento" }),
  ).toHaveAttribute("href", "/documentos");
  expect(screen.queryByRole("link", { name: "Criar uma tarefa" })).toBeNull();
  expect(screen.queryByText(/Agenda e tarefas/)).toBeNull();
});

it("adia apenas nesta sessão, conta e escritório, sem marcar como lida", async () => {
  const user = userEvent.setup();
  const first = mount();
  await user.click(await screen.findByRole("button", { name: "Ver depois" }));
  expect(screen.queryByRole("button", notice)).toBeNull();
  expect(button("Novidades")).toBeEnabled();
  first.unmount();

  const reload = mount();
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.queryByRole("button", notice)).toBeNull();
  reload.unmount();
  for (const [account, org] of [
    ["user-b", "org-a"],
    ["user-a", "org-b"],
  ]) {
    const other = mount(account, org);
    await screen.findByRole("button", notice);
    other.unmount();
  }
  sessionStorage.clear();
  mount();
  await screen.findByRole("button", notice);
  expect(db.insert).not.toHaveBeenCalled();
  await user.click(button("Novidades"));
  await waitFor(() => expect(db.insert).toHaveBeenCalledWith(read));
});

it("não reaproveita a leitura de outra conta ou de outro escritório", async () => {
  db.abortSignal.mockResolvedValueOnce({
    data: [{ release_id: latest }],
    error: null,
  });
  const first = mount();
  await waitFor(() => expect(client.isFetching()).toBe(0));
  first.unmount();
  const other = mount("user-b", "org-a");
  await screen.findByRole("button", notice);
  expect(db.eq).toHaveBeenCalledWith("user_id", "user-b");
  other.unmount();
  mount("user-a", "org-b");
  await screen.findByRole("button", notice);
  expect(db.eq).toHaveBeenCalledWith("organization_id", "org-b");
});

it("aguarda a consulta inicial ao abrir Novidades e preserva as leituras anteriores", async () => {
  let finish!: () => void;
  db.abortSignal.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve({ data: [{ release_id: previous }], error: null });
    }),
  );
  const user = userEvent.setup();
  mount();
  await user.click(button("Novidades"));
  expect(db.insert).not.toHaveBeenCalled();
  await act(async () => finish());
  await waitFor(() => expect(db.insert).toHaveBeenCalledWith(read));
  await user.click(
    await screen.findByRole("button", { name: /Agenda e tarefas/ }),
  );
  expect(db.insert).toHaveBeenCalledTimes(1);
});

it("mantém o aviso oculto e não repete a gravação pendente ao alternar entre novidades", async () => {
  let finish!: () => void;
  db.insert.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = () => resolve({ error: null });
    }),
  );
  const user = userEvent.setup();
  mount();
  await user.click(await screen.findByRole("button", notice));
  await waitFor(() => expect(db.insert).toHaveBeenCalledWith(read));
  await user.click(screen.getByRole("button", { name: /Agenda e tarefas/ }));
  await user.click(button("Voltar"));
  expect(screen.queryByRole("button", notice)).toBeNull();
  await user.click(button("Novidades"));
  expect(db.insert.mock.calls).toEqual([
    [read],
    [{ ...read, release_id: previous }],
  ]);
  await act(async () => finish());
  await user.click(button("Voltar"));
  expect(screen.queryByRole("button", notice)).toBeNull();
});

it("cancela a consulta anterior e grava no escritório da sessão ativa", async () => {
  db.abortSignal.mockReturnValueOnce(new Promise(() => {}));
  const user = userEvent.setup();
  const first = mount();
  await waitFor(() => expect(db.abortSignal).toHaveBeenCalled());
  const [signal] = db.abortSignal.mock.calls[0];
  expect(screen.queryByRole("button", notice)).toBeNull();
  first.unmount();
  expect(signal.aborted).toBe(true);
  mount("user-a", "org-b");
  await user.click(await screen.findByRole("button", notice));
  expect(db.eq).toHaveBeenCalledWith("organization_id", "org-b");
  await waitFor(() =>
    expect(db.insert).toHaveBeenCalledWith({
      ...read,
      organization_id: "org-b",
    }),
  );
});

it("mantém o histórico acessível e reconsulta as leituras após uma falha", async () => {
  db.abortSignal.mockResolvedValue(failure);
  const user = userEvent.setup();
  mount();
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.queryByRole("button", notice)).toBeNull();
  await user.click(button("Novidades"));
  const again = await screen.findByRole("button", retry);
  expect(screen.queryByText(/Detalhe interno/)).toBeNull();
  expect(
    screen.getByRole("heading", { name: "Central de Novidades" }),
  ).toBeVisible();
  await waitFor(() => expect(again).toBeEnabled());
  const attempts = db.abortSignal.mock.calls.length;
  db.abortSignal.mockResolvedValue({
    data: [{ release_id: latest }],
    error: null,
  });
  await user.click(again);
  await waitFor(() => expect(screen.queryByRole("button", retry)).toBeNull());
  expect(db.abortSignal).toHaveBeenCalledTimes(attempts + 1);
  expect(db.insert).not.toHaveBeenCalled();
});

it("oferece nova tentativa se a leitura falhar e aceita uma leitura simultânea", async () => {
  db.insert
    .mockResolvedValueOnce(failure)
    .mockResolvedValueOnce({ error: { code: "23505" } });
  const user = userEvent.setup();
  mount();
  await user.click(await screen.findByRole("button", notice));
  const again = await screen.findByRole("button", retry);
  expect(screen.queryByText(/Detalhe interno/)).toBeNull();
  await user.click(again);
  await waitFor(() => expect(db.insert.mock.calls).toEqual([[read], [read]]));
  await waitFor(() => expect(screen.queryByRole("button", retry)).toBeNull());
  await user.click(button("Voltar"));
  expect(screen.queryByRole("button", notice)).toBeNull();
});

it("remove a opção de repetir a gravação quando outra sessão confirma a leitura", async () => {
  db.insert.mockResolvedValueOnce(failure);
  const user = userEvent.setup();
  mount();
  await user.click(await screen.findByRole("button", notice));
  await screen.findByRole("button", retry);
  db.abortSignal.mockResolvedValueOnce({
    data: [{ release_id: latest }],
    error: null,
  });
  await act(async () => client.refetchQueries({ type: "active" }));
  await waitFor(() => expect(screen.queryByRole("button", retry)).toBeNull());
  expect(db.insert).toHaveBeenCalledTimes(1);
  await user.click(button("Voltar"));
  expect(screen.queryByRole("button", notice)).toBeNull();
});

it("não consulta as leituras quando a NIA está desativada", () => {
  localStorage.setItem(
    "neka.nia:user-a:org-a",
    JSON.stringify({ display: "off" }),
  );
  mount();
  expect(db.from).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", notice)).toBeNull();
});

it.each(["quiet", "mobile"])(
  "inicia recolhida em modo %s e permite consultar as novidades",
  async (mode) => {
    if (mode === "quiet") {
      localStorage.setItem(
        "neka.nia:user-a:org-a",
        JSON.stringify({ display: "quiet" }),
      );
    } else {
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: query.includes("max-width"),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }));
    }
    const user = userEvent.setup();
    mount();
    expect(screen.queryByRole("button", notice)).toBeNull();
    await user.click(button("Abrir NIA"));
    await user.click(button("Novidades"));
    expect(
      await screen.findByRole("heading", { name: "Central de Novidades" }),
    ).toBeVisible();
  },
);

it("abre o chat e encaminha para duas minutas sem expor atalhos de seções fechadas", async () => {
  can.mockImplementation((s: string) => s === "documentos");
  const user = userEvent.setup();
  mount();
  await user.click(button("Conversar com a NIA"));
  expect(screen.queryByRole("button", { name: "Meu dia" })).toBeNull();
  await user.click(button("Comparar minutas"));
  expect(
    screen.getByRole("link", { name: "Abrir NIA Documentos" }),
  ).toHaveAttribute("href", "/documentos#nia-documentos");
  expect(screen.queryByRole("link", { name: "Criar uma tarefa" })).toBeNull();
  await user.click(button("Voltar"));
  await user.click(button("Conversar com a NIA"));
  expect(
    screen.queryByRole("link", { name: "Abrir NIA Documentos" }),
  ).toBeNull();
});
