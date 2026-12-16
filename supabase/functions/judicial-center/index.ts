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
    const { org, action } = await req.json();
    if (action !== "capabilities") return fail();
    if (typeof org !== "string" || !/^[a-f0-9-]{36}$/i.test(org)) return fail();
    const paid = await client.rpc("has_active_organization_subscription", {
      p_organization_id: org,
    });
    if (paid.error || paid.data !== true) return fail();
    const member = await client
      .from("organization_members")
      .select("role")
      .eq("organization_id", org)
      .eq("user_id", user.id)
      .single();
    if (!member.data || member.error) return fail();
    return jsonResponse(req, {
      email: false,
      whatsapp: false,
      institution: false,
      movements: false,
    });
  } catch {
    return fail(503);
  }
});
