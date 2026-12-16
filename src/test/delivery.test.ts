// @vitest-environment node
import { it, expect, vi, afterEach } from "vitest";
import {
  active,
  deliver,
  prod,
  waNumber,
} from "../../supabase/functions/_shared/delivery";
import { commands, verifiedPayload } from "../../supabase/functions/_shared/wa";
import { phoneBR } from "../features/djen/phoneBR";
const config: Record<string, string> = {
  SUPABASE_URL: prod,
  NEKA_RESEND_KEY: "dummy",
  NEKA_RESEND_FROM: "no-reply@example.test",
  NEKA_WA_APP_SECRET: "secret",
  NEKA_WA_PHONE_ID: "12345",
  NEKA_WA_NUMBER: "5593999990000",
  NEKA_WA_VERSION: "v27.0",
  NEKA_WA_TOKEN: "token",
  NEKA_WA_TEMPLATE: "neka_aviso",
  NEKA_WA_VERIFY_TOKEN: "x".repeat(40),
};
const env = (k: string) => config[k];
const wa = (k: string) => (k === "NEKA_WA_ENABLED" ? "true" : env(k));
afterEach(() => vi.restoreAllMocks());
it("habilita apenas os canais completos e respeita a pausa", () => {
  expect(active(env)).toEqual(["email"]);
  expect(waNumber(env)).toBeNull();
  expect(active(wa)).toEqual(["email", "whatsapp"]);
  expect(
    active((k) => (k === "NEKA_ALERT_DELIVERY_ENABLED" ? "false" : wa(k))),
  ).toEqual([]);
  expect(
    active((k) => (k === "NEKA_WA_APP_SECRET" ? undefined : wa(k))),
  ).toEqual(["email"]);
  expect(
    active((k) => (k === "SUPABASE_URL" ? "https://preview.example" : env(k))),
  ).toEqual([]);
  expect(phoneBR("(93) 99999-0000")).toBe("+5593999990000");
  expect(phoneBR("123")).toBe("");
});
it("limita o envio à mensagem genérica e ao destinatário", async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: "id" }))
    .mockResolvedValueOnce(Response.json({ messages: [{ id: "id" }] }));
  const alert = {
    alert_id: "opaque",
    topic: "notice" as const,
    process_number: "1234-privado",
    client: "Cliente de exemplo",
  };
  await deliver({ ...alert, medium: "email" }, "test@example.test", env, send);
  await deliver({ ...alert, medium: "whatsapp" }, "5593999990000", wa, send);
  const req = send.mock.calls[0][1];
  expect(req.headers["Idempotency-Key"]).toBe("neka/alerts/opaque");
  expect(JSON.parse(req.body).text).toContain(
    "https://app.nekajuridico.com.br/intimacoes",
  );
  expect(JSON.parse(send.mock.calls[1][1].body).template).toEqual({
    name: "neka_aviso",
    language: { code: "pt_BR" },
  });
  expect(JSON.stringify(send.mock.calls)).not.toMatch(
    /1234-privado|Cliente de exemplo/,
  );
});
it("aceita apenas assinatura da Meta sobre os bytes originais", async () => {
  const msg = new TextEncoder().encode(
    "The quick brown fox jumps over the lazy dog",
  );
  const sig =
    "sha256=f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8";
  expect(await verifiedPayload(msg, sig, "key")).toBe(true);
  msg[0] = 65;
  expect(await verifiedPayload(msg, sig, "key")).toBe(false);
  expect(await verifiedPayload(msg, "", "key")).toBe(false);
});
it("ignora outras conversas, outro remetente empresarial e eventos de status", () => {
  const code = "12345678-1234-1234-1234-123456789012";
  const messages = [
    "oi",
    "NEKA confirmar " + code,
    "Sair",
    "parar conversa",
  ].map((body) => ({ from: "5593999990000", type: "text", text: { body } }));
  const event = {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            field: "messages",
            value: { metadata: { phone_number_id: "123" }, messages },
          },
        ],
      },
    ],
  };
  expect(commands(event, "456")).toEqual([]);
  expect(commands(event, "123")).toEqual([
    { p_sender: "5593999990000", p_code: code },
    { p_sender: "5593999990000" },
  ]);
});
