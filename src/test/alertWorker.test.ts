import { afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), getUserById: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({
    rpc: mocks.rpc,
    auth: { admin: { getUserById: mocks.getUserById } },
  }),
}));
const id = "12345678-1234-1234-1234-123456789012";
const token = "x".repeat(40);
const mail = vi.fn();
async function start(env: Record<string, string> = {}) {
  const serve = vi.fn();
  const config: Record<string, string> = {
    NEKA_DJEN_WORKER_TOKEN: token,
    SUPABASE_URL: "https://ypmyhdozqneuchtvhygm.supabase.co",
    NEKA_RESEND_KEY: "fake",
    NEKA_RESEND_FROM: "test@example.org",
    ...env,
  };
  vi.stubGlobal("Deno", { serve, env: { get: (key: string) => config[key] } });
  vi.stubGlobal("fetch", mail);
  const path = "../../supabase/functions/send-judicial-alert/index.ts";
  await import(/* @vite-ignore */ path);
  return serve.mock.calls[0][0] as (r: Request) => Promise<Response>;
}
function call(operation = "test-email", key = token) {
  return new Request("https://local.test", {
    method: "POST",
    headers: {
      "x-neka-djen": key,
      "x-neka-operation": operation,
      "x-neka-test-account": id,
    },
  });
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.resetAllMocks();
});
it("bloqueia teste externo à homologação e sem autenticação", async () => {
  const handle = await start({ SUPABASE_URL: "https://another.example.org" });
  expect((await handle(call())).status).toBe(403);
  expect((await handle(call("status", ""))).status).toBe(403);
  expect(mocks.getUserById).not.toHaveBeenCalled();
  expect(mail).not.toHaveBeenCalled();
});
it("configuração do provedor não ativa a fila", async () => {
  const handle = await start();
  expect(await (await handle(call("status"))).json()).toEqual({
    configured: ["email"],
    active: [],
  });
  expect((await handle(call(""))).status).toBe(204);
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(mail).not.toHaveBeenCalled();
});
it("exige e-mail confirmado e usa somente o endereço da conta", async () => {
  const handle = await start();
  const user = { email: "verified@example.org", id };
  mocks.getUserById
    .mockResolvedValueOnce({ data: { user } })
    .mockResolvedValueOnce({
      data: { user: { ...user, email_confirmed_at: "2026-01-12" } },
    });
  expect((await handle(call())).status).toBe(403);
  mail.mockResolvedValueOnce(Response.json({ id: "accepted" }));
  expect((await handle(call())).status).toBe(202);
  expect(mail).toHaveBeenCalledTimes(1);
  const opts = mail.mock.calls[0][1];
  expect(JSON.parse(opts.body)).toMatchObject({
    to: [user.email],
    subject: "NEKA · Teste de avisos",
  });
  expect(opts.headers["Idempotency-Key"]).toBe("judicial/test-" + id);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("registra resposta inconclusiva sem tentar novo envio", async () => {
  const handle = await start({ NEKA_ALERT_DELIVERY_ENABLED: "true" });
  mocks.rpc
    .mockResolvedValueOnce({
      data: [
        { account_id: id, alert_id: "abc", medium: "email", topic: "notice" },
      ],
    })
    .mockResolvedValueOnce({ error: null });
  mocks.getUserById.mockResolvedValueOnce({
    data: {
      user: {
        id,
        email: "verified@example.org",
        email_confirmed_at: "2026-01-12",
      },
    },
  });
  mail.mockRejectedValueOnce(new Error("offline"));
  expect((await handle(call(""))).status).toBe(503);
  expect(mocks.rpc).toHaveBeenLastCalledWith("close_judicial_alert", {
    p_alert: "abc",
    p_state: "uncertain",
  });
  expect(mail).toHaveBeenCalledTimes(1);
});
