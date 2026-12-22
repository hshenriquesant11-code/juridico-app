// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import { sendInvitation } from "../../supabase/functions/send-team-invite/delivery";

const input = {
  invitationId: "00000000-1111-4222-8333-444444444444",
  token: "ab".repeat(32),
  email: "advogada+teste@example.test",
  role: "lawyer",
  expiresAt: "2035-06-17T20:45:00+00:00",
  appOrigin: "https://app.nekajuridico.com.br",
  apiKey: "dummy",
  from: "NEKA <convites@example.test>",
};

afterEach(() => vi.restoreAllMocks());

it("envia o convite uma única vez ao Resend com prazo local e link pessoal", async () => {
  const request = vi.fn().mockResolvedValue(Response.json({ id: "email-id" }));
  expect(await sendInvitation(input, request)).toBe("sent");
  expect(request).toHaveBeenCalledTimes(1);
  const [endpoint, init] = request.mock.calls[0];
  expect(endpoint).toBe("https://api.resend.com/emails");
  expect(init).toMatchObject({
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer dummy",
      "Content-Type": "application/json",
      "Idempotency-Key": "neka/team-invites/" + input.invitationId,
    },
  });
  expect(init.signal).toBeInstanceOf(AbortSignal);
  const mail = JSON.parse(init.body);
  const url = input.appOrigin + "/convite/aceitar#token=" + input.token;
  expect(mail).toEqual({
    from: input.from,
    to: [input.email],
    subject: expect.stringContaining("Convite"),
    text: expect.stringContaining(url),
    html: expect.stringContaining(`href="${url}"`),
  });
  for (const body of [mail.text, mail.html]) {
    expect(body).toContain("Advogado");
    expect(body).toContain("mesmo e-mail");
    expect(body).toContain("17 de junho de 2035");
    expect(body).toContain("17:45");
    expect(body).toContain("horário de Brasília");
    expect(body).not.toContain(input.apiKey);
    expect(body).not.toContain(input.email);
    expect(body).not.toContain("?token=");
  }
});

it.each([
  ["collaborator", "Colaborador"],
  ["admin", "Administrador"],
])("usa o domínio de homologação e a função %s", async (role, label) => {
  const appOrigin = "https://neka-staging.pages.dev";
  const request = vi.fn().mockResolvedValue(Response.json({ id: "email-id" }));
  await sendInvitation(
    { ...input, appOrigin, role, from: "neka@example.test" },
    request,
  );
  const body = JSON.parse(request.mock.calls[0][1].body);
  expect(body.html).toContain(label);
  expect(body.text).toContain(appOrigin + "/convite/aceitar#token=");
  expect(body.html).not.toContain(input.appOrigin);
});

it.each([
  { email: "a@example.test,b@example.test" },
  { email: "a,b@example.test" },
  { email: "a;b@example.test" },
  { email: "a\r\nBcc:b@example.test" },
  { email: "a@example.test\n" },
  { email: "Equipe <a@example.test>" },
  { email: "a@.test" },
  { token: '" onclick="x' },
  { invitationId: "invalid" },
  { appOrigin: "https://app.nekajuridico.com.br.example.test" },
  { role: "owner" },
  { role: "toString" },
  { expiresAt: "invalid" },
  { expiresAt: "2020-01-01T00:00:00Z" },
  { from: "a@example.test\r\nBcc:b@example.test" },
  { apiKey: "" },
])("recusa dados inválidos antes do envio %#", async (change) => {
  const request = vi.fn();
  expect(await sendInvitation({ ...input, ...change }, request)).toBe("failed");
  expect(request).not.toHaveBeenCalled();
});

it.each([
  [401, "failed"],
  [422, "failed"],
  [429, "failed"],
  [408, "unknown"],
  [409, "unknown"],
  [500, "unknown"],
])("trata HTTP %s sem repetir o envio", async (status, expected) => {
  const request = vi
    .fn()
    .mockResolvedValue(Response.json({ id: "ignored" }, { status }));
  expect(await sendInvitation(input, request)).toBe(expected);
  expect(request).toHaveBeenCalledTimes(1);
});

it.each(["", "invalid", "null", "{}", '{"id":"  "}', '{"id":123}'])(
  "não confirma envio sem um identificador válido %#",
  async (body) => {
    const request = vi.fn().mockResolvedValue(new Response(body));
    expect(await sendInvitation(input, request)).toBe("unknown");
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it("limita a espera e não expõe erros do provedor nem repete a tentativa", async () => {
  const timeout = vi.spyOn(AbortSignal, "timeout");
  const request = vi
    .fn()
    .mockRejectedValue(new DOMException(input.apiKey, "TimeoutError"));
  expect(await sendInvitation(input, request)).toBe("unknown");
  expect(timeout).toHaveBeenCalledWith(8000);
  expect(request).toHaveBeenCalledTimes(1);
});
