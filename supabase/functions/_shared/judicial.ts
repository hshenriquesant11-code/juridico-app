export type Institution = {
  tenant: string;
  cpf: string;
  clientId: string;
  secret: string;
  org: string;
  user: string;
};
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
