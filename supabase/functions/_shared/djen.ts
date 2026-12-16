export type Lookup = { number_cnj: string; start_day: string; end_day: string };
export type Notice = {
  source_id: string;
  available_on: string;
  court: string;
  unit_name: string | null;
  certificate: string | null;
  canceled: boolean;
};
export class Pause extends Error {
  readonly seconds: number;
  constructor(seconds: number) {
    super("DJEN unavailable");
    this.seconds = seconds;
  }
}
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Invalid or incomplete DJEN response");
}
function record(x: unknown): Record<string, unknown> {
  check(x && typeof x === "object" && !Array.isArray(x));
  return x as Record<string, unknown>;
}
function day(x: unknown) {
  check(
    typeof x === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(x) &&
      new Date(x).toISOString().slice(0, 10) === x,
  );
  return x;
}
function cooldown(r: Response) {
  const retry = r.headers.get("retry-after");
  if (retry && /^\d+$/.test(retry)) return Math.max(60, Number(retry));
  if (retry && Number.isFinite(Date.parse(retry)))
    return Math.max(60, Math.ceil((Date.parse(retry) - Date.now()) / 1000));
  const reset = Number(r.headers.get("x-ratelimit-reset"));
  return reset > Date.now() / 1000 ? Math.ceil(reset - Date.now() / 1000) : 900;
}
export async function lookup(q: Lookup, request: typeof fetch = fetch) {
  check(/^\d{20}$/.test(q.number_cnj) && day(q.start_day) <= day(q.end_day));
  const rows: Notice[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  for (let page = 1; page <= 5; page++) {
    const url = new URL("https://comunicaapi.pje.jus.br/api/v1/comunicacao");
    url.search = new URLSearchParams({
      numeroProcesso: q.number_cnj,
      dataDisponibilizacaoInicio: q.start_day,
      dataDisponibilizacaoFim: q.end_day,
      itensPorPagina: "100",
      pagina: String(page),
      meio: "D",
    }).toString();
    const response = await request(url, {
      redirect: "error",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) throw new Pause(cooldown(response));
    const wait =
      response.headers.get("x-ratelimit-remaining") === "0"
        ? cooldown(response)
        : 0;
    const body = record(await response.json());
    check(
      body.status === undefined ||
        body.status === "success" ||
        body.status === "sucesso",
    );
    check(
      typeof body.count === "number" &&
        Number.isSafeInteger(body.count) &&
        body.count >= 0 &&
        Array.isArray(body.items),
    );
    total ??= body.count;
    check(body.count === total && seen.size + body.items.length <= total);
    for (const item of body.items) {
      const x = record(item);
      const npu =
        x.numero_processo ?? x.numeroProcesso ?? x.numeroprocessocommascara;
      check(
        typeof npu === "string" && npu.replace(/[.-]/g, "") === q.number_cnj,
      );
      check(
        (typeof x.id === "string" || Number.isSafeInteger(x.id)) &&
          /^\d{1,20}$/.test(String(x.id)) &&
          !seen.has(String(x.id)),
      );
      seen.add(String(x.id));
      check(
        typeof x.tipoComunicacao === "string" &&
          x.tipoComunicacao.trim().length > 0,
      );
      if (
        x.tipoComunicacao
          .trim()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase() !== "intimacao"
      )
        continue;
      check(x.meio === "D");
      const available = day(x.data_disponibilizacao ?? x.dataDisponibilizacao);
      check(available >= q.start_day && available <= q.end_day);
      check(
        typeof x.siglaTribunal === "string" &&
          x.siglaTribunal.trim().length > 0 &&
          typeof x.ativo === "boolean",
      );
      rows.push({
        source_id: String(x.id),
        court: x.siglaTribunal,
        unit_name: typeof x.nomeOrgao === "string" ? x.nomeOrgao : null,
        available_on: available,
        certificate:
          typeof x.hash === "string" && /^[A-Za-z0-9_-]{8,150}$/.test(x.hash)
            ? x.hash
            : null,
        canceled:
          !x.ativo ||
          Boolean(x.data_cancelamento || x.dataCancelamento) ||
          x.status === "C",
      });
    }
    if (seen.size === total) return { rows, wait };
    if (wait) throw new Pause(wait);
    check(body.items.length > 0);
  }
  throw new Error("Incomplete DJEN pagination");
}
