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
it("não aceita mais operações avulsas de teste ou acesso anônimo", async () => {
  const handle = await start();
  expect((await handle(call())).status).toBe(400);
  expect((await handle(call("status", ""))).status).toBe(403);
  expect(mail).not.toHaveBeenCalled();
});
it("mantém a homologação inativa e expõe só os nomes dos canais ao operador", async () => {
  const handle = await start();
  expect(await (await handle(call("status"))).json()).toEqual({
    configured: ["email"],
    active: [],
  });
  expect((await handle(call(""))).status).toBe(204);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it.each(["canceled", "changed", "accepted", "uncertain"])(
  "confere o destinatário e fecha a reserva em %s",
  async (scenario) => {
    const handle = await start({ NEKA_ALERT_DELIVERY_ENABLED: "true" });
    const account = "verified@example.test";
    mocks.rpc
      .mockResolvedValueOnce({
        data: [
          { account_id: id, alert_id: "abc", medium: "email", topic: "notice" },
        ],
      })
      .mockResolvedValueOnce({
        data:
          scenario === "canceled"
            ? null
            : scenario === "changed"
              ? "other@example.test"
              : account,
      })
      .mockResolvedValueOnce({ error: null })
      .mockResolvedValueOnce({ data: [] });
    mocks.getUserById.mockResolvedValueOnce({
      data: { user: { id, email: account, email_confirmed_at: "2026-12-11" } },
    });
    if (scenario === "uncertain") mail.mockRejectedValueOnce(Error());
    else mail.mockResolvedValueOnce(Response.json({ id: "accepted" }));
    expect((await handle(call(""))).status).toBe(
      scenario === "uncertain" ? 503 : 204,
    );
    const shouldSend = ["accepted", "uncertain"].includes(scenario);
    expect(mocks.rpc).toHaveBeenCalledWith("close_judicial_alert", {
      p_alert: "abc",
      p_state: shouldSend ? scenario : "skipped",
    });
    expect(mail).toHaveBeenCalledTimes(shouldSend ? 1 : 0);
  },
);
