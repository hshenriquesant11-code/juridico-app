import { createClient } from "@supabase/supabase-js";
import {
  jsonResponse,
  preflightResponse,
  originIsAllowed,
} from "../_shared/http.ts";
import {
  deliveryChannels,
  listInstitution,
  type Institution,
} from "../_shared/judicial.ts";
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
    const manager = ["owner", "admin"].includes(member.data.role);
    const bindings: Institution[] = JSON.parse(env("NEKA_CNJ_HML") || "[]");
    const binding = bindings.find((x) => x.org === org && x.user === user.id);
    if (action === "capabilities") {
      const channels = deliveryChannels(env);
      return jsonResponse(req, {
        email: !!user.email_confirmed_at && channels.includes("email"),
        whatsapp: !!user.phone_confirmed_at && channels.includes("whatsapp"),
        institution: !!binding && manager,
        phoneSetup:
          channels.includes("whatsapp") && env("NEKA_SMS_ENABLED") === "true",
      });
    }
    if (!manager) return fail();
    if (action === "institution" && binding)
      return jsonResponse(
        req,
        await listInstitution(binding, org, user.id, new Date()),
      );
    return fail();
  } catch {
    return fail(503);
  }
});
