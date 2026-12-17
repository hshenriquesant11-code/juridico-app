import { lookup, Pause } from "../_shared/djen.ts";
import { createClient } from "@supabase/supabase-js";
import {
  jsonResponse,
  preflightResponse,
  originIsAllowed,
} from "../_shared/http.ts";
const env = (key: string) => Deno.env.get(key);
Deno.serve(async (req) => {
  const fail = (status = 403) =>
    jsonResponse(req, { error: "Indisponível" }, status);
  if (!originIsAllowed(req)) return fail();
  if (req.method === "OPTIONS") return preflightResponse(req);
  const authorization = req.headers.get("authorization");
  if (req.method !== "POST" || !authorization?.startsWith("Bearer "))
    return fail();
  try {
    const url = env("SUPABASE_URL")!;
    const client = createClient(url, env("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false },
    });
    const {
      data: { user },
      error,
    } = await client.auth.getUser(authorization.slice(7));
    if (error || !user) return fail();
    const { org, number } = await req.json();
    if (
      typeof org !== "string" ||
      !/^[a-f0-9-]{36}$/i.test(org) ||
      typeof number !== "string" ||
      !/^\d{20}$/.test(number) ||
      98n - (BigInt(number.slice(0, 7) + number.slice(9) + "00") % 97n) !==
        BigInt(number.slice(7, 9))
    )
      return fail(400);
    const quota = await client.rpc("reserve_judicial_search", { p_org: org });
    if (quota.error) return fail();
    if (quota.data !== true) return fail(429);
    const end_day = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/Sao_Paulo",
    }).format(new Date());
    const start_day = new Date(Date.parse(end_day) - 13 * 86400000)
      .toISOString()
      .slice(0, 10);
    const { rows, actions } = await lookup({
      number_cnj: number,
      start_day,
      end_day,
    });
    const history = [
      ...rows.map((n) => ({
        day: n.available_on,
        kind: "Intimação",
        canceled: n.canceled,
        court: n.court,
      })),
      ...actions.map((x) => ({
        day: x.available_on,
        kind: x.kind,
        canceled: x.canceled,
        court: null,
      })),
    ].sort((a, b) => b.day.localeCompare(a.day));
    return jsonResponse(req, { history, start_day, end_day });
  } catch (err) {
    return fail(err instanceof Pause ? 503 : 502);
  }
});
