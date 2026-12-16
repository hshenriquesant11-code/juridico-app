import { createClient } from "@supabase/supabase-js";
import { lookup, Pause, type Lookup, type Notice } from "../_shared/djen.ts";
type Claim = Lookup & { watch_id: string; token: string };
Deno.serve(async (request) => {
  const secret = Deno.env.get("NEKA_DJEN_WORKER_TOKEN");
  if (
    request.method !== "POST" ||
    !secret ||
    secret.length < 32 ||
    request.headers.get("x-neka-djen") !== secret
  )
    return new Response(null, { status: 403 });
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  const { data, error } = await admin.rpc("claim_djen");
  if (error) return new Response(null, { status: 503 });
  const job: Claim | undefined = data?.[0];
  if (!job) return new Response(null, { status: 204 });
  let rows: Notice[] | null = null;
  let wait = 0;
  try {
    const result = await lookup(job);
    rows = result.rows;
    wait = result.wait;
  } catch (e) {
    if (e instanceof Pause) wait = e.seconds;
  }
  const { error: writeError, data: stored } = await admin.rpc("finish_djen", {
    p_watch: job.watch_id,
    p_token: job.token,
    p_until: job.end_day,
    p_rows: rows,
    p_wait: wait,
  });
  return new Response(null, {
    status: writeError || !stored || rows === null ? 503 : 204,
  });
});
