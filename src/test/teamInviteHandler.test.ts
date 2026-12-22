// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { handleTeamInvite } from "../../supabase/functions/send-team-invite/handler";

const api = "https://hseympfpcqcygdygiafj.supabase.co";
const app = "https://app.nekajuridico.com.br";
const userId = "11000000-0000-4000-8000-000000000001";
const invitation_id = "12000000-0000-4000-8000-000000000001";
const token = "b".repeat(64);
const body = { invitation_id, token };
const config: Record<string, string> = {
  SUPABASE_URL: api,
  SUPABASE_ANON_KEY: "public-fixture",
  SUPABASE_SERVICE_ROLE_KEY: "server-fixture",
  NEKA_RESEND_KEY: "local-fixture",
  NEKA_RESEND_FROM: "NEKA <notify@example.test>",
};
const encode = (value: object) =>
  btoa(JSON.stringify(value))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const session = [
  encode({ alg: "HS256", typ: "JWT" }),
  encode({
    sub: userId,
    role: "authenticated",
    aal: "aal2",
    exp: Math.floor(Date.now() / 1000) + 3600,
  }),
  encode({ mock: true }),
].join(".");

function invitation(
  data: object = body,
  origin = app,
  authorization = "Bearer " + session,
) {
  return new Request(api + "/functions/v1/send-team-invite", {
    method: "POST",
    headers: { "Content-Type": "application/json", origin, authorization },
    body: JSON.stringify(data),
  });
}

function fixture({
  reservation = "reserved",
  auth = true,
  provider = 200,
  finish = true,
  verified = true,
} = {}) {
  const calls: {
    path: string;
    headers: Headers;
    data: Record<string, unknown>;
  }[] = [];
  // All HTTP, including Supabase Auth, stays in memory. There are no live credentials.
  const request = vi.fn<typeof fetch>(async (resource, options) => {
    const url = new URL(resource instanceof Request ? resource.url : resource);
    const path = url.pathname;
    calls.push({
      path,
      headers: new Headers(options?.headers),
      data: JSON.parse(String(options?.body ?? "{}")),
    });
    if (url.origin === api && path === "/auth/v1/user") {
      return auth
        ? Response.json({
            id: userId,
            email_confirmed_at: verified ? "2026-01-01T00:00:00Z" : null,
          })
        : Response.json({ message: "fixture" }, { status: 401 });
    }
    if (
      url.origin === api &&
      path === "/rest/v1/rpc/reserve_team_invitation_email"
    )
      return Response.json({
        status: reservation,
        email: "member@example.test",
        role: "lawyer",
        expires_at: new Date(Date.now() + 86400000).toISOString(),
      });
    if (url.href === "https://api.resend.com/emails")
      return Response.json({ id: "mail-id" }, { status: provider });
    if (
      url.origin === api &&
      path === "/rest/v1/rpc/finish_team_invitation_email"
    )
      return Response.json(finish, { status: finish ? 200 : 403 });
    throw Error("Unexpected request");
  });
  const run = (
    req = invitation(),
    env: Record<string, string | undefined> = config,
  ) => handleTeamInvite(req, (k) => env[k], request);
  return { run, calls };
}

describe("função de envio de convites", () => {
  it("usa o destinatário do banco, a sessão confirmada e o hash do convite", async () => {
    const { run, calls } = fixture();
    const response = await run();
    expect(await response.json()).toEqual({ status: "sent" });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const reserve = calls.find((c) =>
      c.path.endsWith("/reserve_team_invitation_email"),
    )!;
    expect(reserve.data).toEqual({
      p_invitation_id: invitation_id,
      p_actor_id: userId,
      p_aal: "aal2",
      p_token_hash:
        "a0fab1377f49a759b57f63318262ebe89fabfc990e8e93ceac2984561482b9d4",
    });
    expect(reserve.headers.get("apikey")).toBe(
      config.SUPABASE_SERVICE_ROLE_KEY,
    );
    const mail = calls.filter((c) => c.path === "/emails");
    expect(mail).toHaveLength(1);
    expect(mail[0].data.to).toEqual(["member@example.test"]);
    expect(mail[0].data.text).toContain(
      app + "/convite/aceitar#token=" + token,
    );
    expect(mail[0].headers.get("authorization")).toBe(
      "Bearer " + config.NEKA_RESEND_KEY,
    );
    expect(calls.at(-1)?.data).toEqual({
      p_invitation_id: invitation_id,
      p_status: "sent",
    });
    expect(JSON.stringify(calls.map((c) => c.data))).not.toContain(session);
  });
  it.each(["unavailable", "duplicate", "limited"])(
    "não entrega quando a reserva retorna %s",
    async (reservation) => {
      const { run, calls } = fixture({ reservation });
      expect(await (await run()).json()).toEqual({ status: reservation });
      expect(calls.some((c) => c.path === "/emails")).toBe(false);
    },
  );
  it.each([{ auth: false }, { verified: false }])(
    "exige sessão ativa e e-mail confirmado",
    async (config) => {
      const { run, calls } = fixture(config);
      expect((await run()).status).toBe(401);
      expect(calls.every((c) => c.path.startsWith("/auth/"))).toBe(true);
    },
  );
  it("restringe a origem e permite o preflight do aplicativo", async () => {
    const { run, calls } = fixture();
    const preflight = await run(
      new Request(api, { method: "OPTIONS", headers: { origin: app } }),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe(app);
    const other = await run(invitation(body, "https://preview.example.test"));
    expect(other.status).toBe(403);
    expect(other.headers.has("access-control-allow-origin")).toBe(false);
    expect((await run(invitation(body, app, ""))).status).toBe(401);
    expect(calls).toHaveLength(0);
  });
  it.each([
    { ...body, email: "extra@example.test" },
    { ...body, p_actor_id: userId },
    { ...body, token: "invalid" },
    { ...body, invitation_id: "invalid" },
    { ...body, token: "x".repeat(513) },
  ])("ignora dados fora do contrato", async (data) => {
    const { run, calls } = fixture();
    expect((await run(invitation(data))).status).toBe(400);
    expect(calls).toHaveLength(0);
  });
  it("não envia fora de produção, com pausa ou sem configuração", async () => {
    const { run, calls } = fixture();
    for (const change of [
      { NEKA_RESEND_KEY: "" },
      { NEKA_RESEND_FROM: "" },
      { NEKA_INVITATION_EMAIL_ENABLED: "false" },
    ]) {
      expect(
        await (await run(invitation(), { ...config, ...change })).json(),
      ).toEqual({ status: "unavailable" });
    }
    const stage = await run(
      invitation(body, "https://neka-staging.pages.dev"),
      { ...config, SUPABASE_URL: "https://ypmyhdozqneuchtvhygm.supabase.co" },
    );
    expect(await stage.json()).toEqual({ status: "unavailable" });
    expect(calls).toHaveLength(0);
  });
  it.each([
    [429, "failed"],
    [503, "unknown"],
    [200, "sent"],
  ] as const)(
    "preserva o resultado %s se o registro final falhar",
    async (provider, status) => {
      const { run, calls } = fixture({ provider, finish: false });
      expect(await (await run()).json()).toEqual({ status });
      expect(calls.filter((c) => c.path === "/emails")).toHaveLength(1);
      expect(calls.at(-1)?.data.p_status).toBe(status);
    },
  );
});
