import { createClient } from "@supabase/supabase-js";
import { verifiedPayload, commands } from "../_shared/wa.ts";
Deno.serve(async (req) => {
  const verify = Deno.env.get("NEKA_WA_VERIFY_TOKEN"),
    phone = Deno.env.get("NEKA_WA_PHONE_ID"),
    secret = Deno.env.get("NEKA_WA_APP_SECRET");
  const reply = (status: number) => new Response(null, { status });
  if (!verify || verify.length < 32 || !phone || !secret) return reply(503);
  if (req.method === "GET") {
    const params = new URL(req.url).searchParams;
    const c = params.get("hub.challenge");
    return params.get("hub.mode") === "subscribe" &&
      params.get("hub.verify_token") === verify &&
      c &&
      /^\d{1,64}$/.test(c)
      ? new Response(c, {
          headers: {
            "Content-Type": "text/plain",
            "Cache-Control": "no-store",
          },
        })
      : reply(403);
  }
  if (req.method !== "POST") return reply(405);
  if (Number(req.headers.get("content-length")) > 1048576) return reply(413);
  try {
    const payload = new Uint8Array(await req.arrayBuffer());
    if (payload.length > 1048576) return reply(413);
    if (
      !(await verifiedPayload(
        payload,
        req.headers.get("x-hub-signature-256") ?? "",
        secret,
      ))
    )
      return reply(403);
    const events = commands(
      JSON.parse(new TextDecoder().decode(payload)),
      phone,
    );
    if (!events.length) return reply(200);
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );
    for (const action of events) {
      const { error } = await admin.rpc(
        action.p_code ? "finish_wa_pair" : "stop_wa",
        action,
      );
      if (error) return reply(503);
    }
    return reply(200);
  } catch {
    return reply(503);
  }
});
