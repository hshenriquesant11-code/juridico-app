import { beforeEach, expect, it, vi } from "vitest";
import { screen, render, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AccountSafety, SafetyWatch } from "../features/auth/AccountSafety";
import {
  getCaseDocumentSignedUrl,
  type CaseDocumentRecord,
} from "../repositories/documentRepository";
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  out: vi.fn(),
  issue: vi.fn(),
  request: vi.fn(),
}));
vi.mock("../app/providers/useAuth", () => ({
  useAuth: () => ({
    user: { id: "a" },
    authClient: { rpc: m.rpc, auth: { signOut: m.out } },
    signOut: vi.fn(),
  }),
}));
vi.mock("../lib/supabase/client", () => ({
  supabase: {
    rpc: m.request,
    storage: { from: () => ({ createSignedUrl: m.issue }) },
  },
}));
const at = "2027-01-02T02:00:00+00:00";
const initial = {
  data: {
    recent: 1,
    others: 1,
    burst: false,
    sessions: [
      { current: true, started: at, device: "Windows" },
      { current: false, started: at, device: "iPhone" },
    ],
    requests: [{ at, purpose: "nia" }],
  },
  error: null,
};
function mount(watch = false) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        {watch ? (
          <SafetyWatch org="o">
            <p>Minha área</p>
          </SafetyWatch>
        ) : (
          <AccountSafety org="o" />
        )}
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  m.rpc.mockResolvedValue(initial);
  m.out.mockResolvedValue({ error: null });
});
it("preserva o uso sem MFA e só encerra as outras sessões após confirmação", async () => {
  const user = userEvent.setup();
  mount();
  expect(await screen.findByText("iPhone")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Configurar autenticador" }),
  ).toBeEnabled();
  await user.click(screen.getByText("Minhas solicitações de documentos"));
  expect(screen.getByText("Leitura pela NIA")).toBeVisible();
  await user.click(screen.getByText("Encerrar outras sessões"));
  await user.click(screen.getByText("Cancelar"));
  expect(m.out).not.toHaveBeenCalled();
  await user.click(screen.getByText("Encerrar outras sessões"));
  m.rpc.mockResolvedValue({
    data: {
      ...initial.data,
      others: 0,
      recent: 0,
      sessions: initial.data.sessions.slice(0, 1),
    },
  });
  await user.click(screen.getByText("Confirmar saída nos outros dispositivos"));
  expect(await screen.findByText(/Só esta sessão/)).toBeVisible();
  expect(m.out).toHaveBeenCalledExactlyOnceWith({ scope: "others" });
  expect(screen.queryByText("iPhone")).toBeNull();
});
it("não inventa sucesso quando a saída falha", async () => {
  const user = userEvent.setup();
  m.out.mockResolvedValue({ error: Error("segredo") });
  mount();
  await user.click(await screen.findByText("Encerrar outras sessões"));
  await user.click(screen.getByText("Confirmar saída nos outros dispositivos"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Não foi possível confirmar",
  );
  expect(screen.queryByText(/segredo/)).toBeNull();
});
it("mantém o trabalho disponível se a consulta de alertas falhar", async () => {
  m.rpc.mockRejectedValue(Error("segredo"));
  mount(true);
  await waitFor(() => expect(m.rpc).toHaveBeenCalled());
  expect(screen.getByText("Minha área")).toBeVisible();
  expect(screen.queryByText(/segredo/)).toBeNull();
});
it("oculta o conteúdo diante da revogação confirmada", async () => {
  m.rpc.mockResolvedValue({ error: { code: "PT401" } });
  mount(true);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Esta sessão terminou",
  );
  expect(screen.queryByText("Minha área")).toBeNull();
});
it("alerta sobre volume anormal sem bloquear a navegação", async () => {
  m.rpc.mockResolvedValue({ data: { ...initial.data, burst: true } });
  mount(true);
  expect(await screen.findByRole("status")).toHaveTextContent("10 ou mais");
  expect(screen.getByRole("link", { name: "Revisar acessos" })).toHaveAttribute(
    "href",
    "/configuracoes?aba=seguranca",
  );
  await userEvent.click(screen.getByText("Dispensar"));
  expect(screen.queryByRole("status")).toBeNull();
});
const doc = {
  status: "available",
  organization_id: "o",
  id: "d",
  storage_path: "o/d.pdf",
  original_name: "privado.pdf",
} as CaseDocumentRecord;
it.each(["download", "nia"] as const)(
  "registra %s antes do link temporário",
  async (purpose) => {
    m.request.mockResolvedValue({ data: doc.storage_path });
    m.issue.mockResolvedValue({ data: { signedUrl: "link" } });
    expect(await getCaseDocumentSignedUrl(doc, purpose)).toBe("link");
    expect(m.request).toHaveBeenCalledExactlyOnceWith("request_document", {
      p_org: "o",
      p_document: "d",
      p_purpose: purpose,
    });
    expect(m.issue).toHaveBeenCalledWith(doc.storage_path, 60, {
      download: true,
    });
    expect(m.request.mock.invocationCallOrder[0]).toBeLessThan(
      m.issue.mock.invocationCallOrder[0],
    );
  },
);
it.each([{ error: { message: "privado" } }, { data: "x/y" }, { data: null }])(
  "impede o link sem autorização correspondente",
  async (answer) => {
    m.request.mockResolvedValue(answer);
    await expect(getCaseDocumentSignedUrl(doc)).rejects.toThrow(
      /confirmar o acesso/,
    );
    expect(m.issue).not.toHaveBeenCalled();
  },
);
