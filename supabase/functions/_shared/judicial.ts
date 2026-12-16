export type Institution = {
  tenant: string;
  cpf: string;
  clientId: string;
  secret: string;
  org: string;
  user: string;
};
type Env = (name: string) => string | undefined;
function ensure(value: unknown): asserts value {
  if (!value) throw new Error("Invalid external response");
}
async function json(request: typeof fetch, url: string, options: RequestInit) {
  const response = await request(url, {
    ...options,
    signal: AbortSignal.timeout(9000),
    redirect: "error",
  });
  ensure(response.ok);
  return await response.json();
}
// Only homologation and only the list operation. Never follow links, tickets, or document URLs.
export async function listInstitution(
  binding: Institution,
  org: string,
  user: string,
  now: Date,
  request = fetch,
) {
  ensure(
    binding.org === org &&
      binding.user === user &&
      /^\d{11}$/.test(binding.cpf) &&
      /^[a-f0-9-]{36}$/i.test(binding.tenant) &&
      binding.clientId &&
      binding.secret,
  );
  const token = await json(
    request,
    "https://sso.stg.cloud.pje.jus.br/auth/realms/pje/protocol/openid-connect/token",
    {
      method: "POST",
      body: new URLSearchParams({
        client_id: binding.clientId,
        client_secret: binding.secret,
        grant_type: "client_credentials",
      }),
    },
  );
  ensure(typeof token.access_token === "string" && token.access_token);
  const filter = new URLSearchParams({
    statusCiente: "A",
    page: "0",
    size: "50",
    dataInicio: new Date(+now - 6 * 86400000).toISOString(),
    dataFim: now.toISOString(),
  });
  const result = await json(
    request,
    "https://gateway.stg.cloud.pje.jus.br/domicilio-eletronico-hml/api/v1/comunicacoes?" +
      filter,
    {
      headers: {
        Authorization: "Bearer " + token.access_token,
        tenantId: binding.tenant,
        "On-behalf-Of": binding.cpf,
      },
    },
  );
  ensure(Array.isArray(result.data));
  let restricted = 0;
  const rows = [];
  for (const x of result.data) {
    if (x.segredoJustica !== false) {
      restricted++;
      continue;
    }
    ensure(
      typeof x.status === "string" &&
        typeof x.dataComunicacao === "string" &&
        x.numeroComunicacao,
    );
    rows.push({
      id: String(x.numeroComunicacao),
      status: x.status,
      date: x.dataComunicacao.slice(0, 10),
    });
  }
  return { rows, restricted, limit: 50 };
}
export async function indexedMoves(
  npu: string,
  token: string,
  request = fetch,
) {
  ensure(/^\d{20}$/.test(npu) && token);
  const formatted = npu.replace(
    /^(\d{7})(\d\d)(\d{4})(\d)(\d\d)(\d{4})$/,
    "$1-$2.$3.$4.$5.$6",
  );
  const body = await json(
    request,
    "https://api.escavador.com/api/v2/processos/numero_cnj/" +
      formatted +
      "/movimentacoes?limit=20&ordem=desc",
    {
      headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    },
  );
  ensure(Array.isArray(body.items));
  return body.items.map((x: Record<string, unknown>) => {
    ensure(
      /^\d+$/.test(String(x.id)) &&
        typeof x.data === "string" &&
        /^\d{4}-\d\d-\d\d$/.test(x.data) &&
        typeof x.tipo === "string" &&
        x.tipo.trim().length >= 2,
    );
    return {
      provider: "escavador",
      provider_id: String(x.id),
      movement_day: x.data,
      summary: x.tipo.slice(0, 240),
    };
  });
}
export function enabledChannels(env: Env) {
  const channels = [];
  if (env("NEKA_RESEND_KEY") && env("NEKA_RESEND_FROM")) channels.push("email");
  if (
    env("NEKA_WA_TOKEN") &&
    /^\d+$/.test(env("NEKA_WA_PHONE_ID") ?? "") &&
    /^v\d+\.0$/.test(env("NEKA_WA_VERSION") ?? "") &&
    env("NEKA_WA_TEMPLATE")
  )
    channels.push("whatsapp");
  return channels;
}
export type Alert = {
  alert_id: string;
  medium: "email" | "whatsapp";
  topic: "deadline" | "notice";
};
export async function deliver(
  alert: Alert,
  destination: string,
  env: Env,
  request = fetch,
) {
  ensure(enabledChannels(env).includes(alert.medium));
  const email = alert.medium === "email";
  const url = email
    ? "https://api.resend.com/emails"
    : "https://graph.facebook.com/" +
      env("NEKA_WA_VERSION") +
      "/" +
      env("NEKA_WA_PHONE_ID") +
      "/messages";
  ensure(
    email
      ? /^[^\s@]+@[^\s@]+$/.test(destination)
      : /^55\d{10,11}$/.test(destination),
  );
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: "Bearer " + env(email ? "NEKA_RESEND_KEY" : "NEKA_WA_TOKEN"),
  };
  if (email) headers["Idempotency-Key"] = "judicial/" + alert.alert_id;
  const body = email
    ? {
        from: env("NEKA_RESEND_FROM"),
        to: [destination],
        subject: "NEKA · Confira sua agenda e intimações",
        text:
          (alert.topic === "deadline"
            ? "Há um lembrete de prazo cadastrado para amanhã."
            : "Há uma atualização na caixa de intimações.") +
          " Acesse a NEKA e confira os canais oficiais. Para ajustar os avisos, abra Intimações na sua conta.",
      }
    : {
        messaging_product: "whatsapp",
        to: destination,
        type: "template",
        template: {
          name: env("NEKA_WA_TEMPLATE"),
          language: { code: "pt_BR" },
        },
      };
  const result = await json(request, url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
  ensure(email ? result.id : result.messages?.[0]?.id);
}
