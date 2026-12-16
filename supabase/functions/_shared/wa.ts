// Accept only signed messages delivered to the configured business number.
export async function verifiedPayload(
  body: Uint8Array,
  signature: string,
  secret: string,
) {
  if (!secret || !/^sha256=[a-f0-9]{64}$/.test(signature)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const bytes = Uint8Array.from(signature.slice(7).match(/../g)!, (x) =>
    parseInt(x, 16),
  );
  return crypto.subtle.verify("HMAC", key, bytes, new Uint8Array(body));
}
type Inbox = {
  object?: string;
  entry?: {
    changes?: {
      field: string;
      value?: {
        metadata?: { phone_number_id?: string };
        messages?: { type: string; from?: string; text?: { body?: string } }[];
      };
    }[];
  }[];
};
export function commands(data: Inbox, phoneId: string) {
  const actions: { p_sender: string; p_code?: string }[] = [];
  if (data?.object !== "whatsapp_business_account" || !phoneId) return actions;
  for (const e of data.entry ?? [])
    for (const c of e.changes ?? []) {
      if (
        c.field !== "messages" ||
        c.value?.metadata?.phone_number_id !== phoneId
      )
        continue;
      for (const m of c.value?.messages ?? []) {
        if (
          m.type !== "text" ||
          !m.from ||
          !/^55[1-9]\d{9,10}$/.test(m.from) ||
          typeof m.text?.body !== "string"
        )
          continue;
        const text = m.text.body.trim();
        const code =
          /^NEKA confirmar ([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/i.exec(
            text,
          )?.[1];
        if (code) actions.push({ p_sender: m.from, p_code: code });
        else if (
          /^(?:sair|parar|stop|cancelar|descadastrar)(?: neka)?[.!]?$/i.test(
            text,
          )
        )
          actions.push({ p_sender: m.from });
      }
    }
  return actions;
}
