import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MfaGate, MfaSettings } from "../features/auth/MfaSecurity";
const mocks = vi.hoisted(() => ({
  factors: [] as { factor_type: string; status: string }[],
  aal: vi.fn(),
  list: vi.fn(),
  verify: vi.fn(),
  enroll: vi.fn(),
  unenroll: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("../app/providers/useAuth", () => ({
  useAuth: () => ({
    user: { id: "test", factors: mocks.factors },
    session: { expires_at: 1 },
    signOut: mocks.signOut,
    authClient: {
      auth: {
        mfa: {
          getAuthenticatorAssuranceLevel: mocks.aal,
          listFactors: mocks.list,
          challengeAndVerify: mocks.verify,
          enroll: mocks.enroll,
          unenroll: mocks.unenroll,
        },
      },
    },
  }),
}));
function view(settings = false) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      {settings ? (
        <MfaSettings />
      ) : (
        <MfaGate>
          <h1>Conteúdo protegido</h1>
        </MfaGate>
      )}
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.factors.length = 0;
  mocks.aal.mockResolvedValue({
    data: { currentLevel: "aal1", nextLevel: "aal2" },
    error: null,
  });
  mocks.list.mockResolvedValue({
    data: { totp: [{ id: "factor-test", status: "verified" }] },
    error: null,
  });
});
describe("MFA da conta", () => {
  it("nega codigo invalido e libera somente apos confirmar o segundo fator", async () => {
    mocks.factors.push({ factor_type: "totp", status: "verified" });
    view();
    const start = await screen.findByRole("button", {
      name: "Confirmar com autenticador",
    });
    expect(start).toHaveAccessibleDescription(/concluir o acesso/);
    expect(screen.queryByText(/proteção opcional/)).toBeNull();
    fireEvent.click(start);
    fireEvent.change(await screen.findByLabelText("Código de seis dígitos"), {
      target: { value: "123456" },
    });
    mocks.verify.mockResolvedValueOnce({ error: { message: "invalid" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar código" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Código inválido",
    );
    expect(screen.queryByText("Conteúdo protegido")).not.toBeInTheDocument();
    mocks.verify.mockImplementation(async () => {
      mocks.aal.mockResolvedValue({
        data: { currentLevel: "aal2", nextLevel: "aal2" },
        error: null,
      });
      return { error: null };
    });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar código" }));
    expect(await screen.findByText("Conteúdo protegido")).toBeInTheDocument();
    expect(mocks.verify).toHaveBeenCalledWith({
      factorId: "factor-test",
      code: "123456",
    });
  });
  it("falha fechada quando a verificacao de protecao falha", async () => {
    mocks.aal.mockResolvedValue({ data: null, error: { message: "offline" } });
    view();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Não foi possível verificar",
    );
    expect(screen.queryByText("Conteúdo protegido")).not.toBeInTheDocument();
  });
  it("permite conta ainda sem MFA cadastrado", async () => {
    mocks.aal.mockResolvedValue({
      data: { currentLevel: "aal1", nextLevel: "aal1" },
      error: null,
    });
    view();
    expect(await screen.findByText("Conteúdo protegido")).toBeInTheDocument();
  });
  it("mostra o autenticador verificado sem pedir nova configuração", () => {
    mocks.factors.push({ factor_type: "totp", status: "verified" });
    view(true);
    expect(screen.getByRole("status")).toHaveTextContent(/Autenticador ativo/);
    expect(screen.getByText(/Antes de trocar de celular/)).toBeVisible();
    expect(screen.queryByRole("button")).toBeNull();
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.enroll).not.toHaveBeenCalled();
  });
  it("confere o cadastro antes de iniciar a configuração se a sessão estiver desatualizada", async () => {
    view(true);
    fireEvent.click(
      screen.getByRole("button", { name: "Configurar autenticador" }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      /Autenticador ativo/,
    );
    expect(mocks.enroll).not.toHaveBeenCalled();
  });
  it("só indica ativação depois de confirmar o código e remove a chave da tela", async () => {
    mocks.factors.push({ factor_type: "totp", status: "unverified" });
    mocks.list.mockResolvedValue({ data: { totp: [] }, error: null });
    mocks.enroll.mockResolvedValue({
      data: {
        id: "pending",
        totp: { qr_code: "data:image/svg+xml,test", secret: "SYNTHETIC" },
      },
      error: null,
    });
    mocks.verify.mockResolvedValue({ error: null });
    view(true);
    const start = screen.getByRole("button", {
      name: "Configurar autenticador",
    });
    expect(start).toHaveAccessibleDescription(/proteção opcional/);
    expect(mocks.enroll).not.toHaveBeenCalled();
    fireEvent.click(start);
    const input = await screen.findByLabelText("Código de seis dígitos");
    expect(input).toHaveAccessibleDescription(/Nunca compartilhe/);
    expect(screen.getByText("SYNTHETIC")).toBeInTheDocument();
    expect(screen.queryByText(/Autenticador ativo/)).toBeNull();
    fireEvent.change(input, { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar código" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      /Autenticador ativo/,
    );
    expect(screen.queryByText("SYNTHETIC")).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByLabelText("Código de seis dígitos")).toBeNull();
  });
  it("cancela apenas o fator pendente criado na configuracao", async () => {
    mocks.list.mockResolvedValue({ data: { totp: [] }, error: null });
    mocks.enroll.mockResolvedValue({
      data: {
        id: "pending",
        totp: { qr_code: "data:image/svg+xml,test", secret: "SYNTHETIC" },
      },
      error: null,
    });
    mocks.unenroll.mockResolvedValue({ error: null });
    view(true);
    fireEvent.click(
      screen.getByRole("button", { name: "Configurar autenticador" }),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: "Cancelar configuração" }),
    );
    expect(
      await screen.findByRole("button", { name: "Configurar autenticador" }),
    ).toBeInTheDocument();
    expect(mocks.unenroll).toHaveBeenCalledWith({ factorId: "pending" });
  });
});
