import { createClient } from "@supabase/supabase-js";
import { sendInvitation } from "./delivery.ts";

type Env = (name: string) => string | undefined;
const production = "https://hseympfpcqcygdygiafj.supabase.co";
const staging = "https://ypmyhdozqneuchtvhygm.supabase.co";
const app = "https://app.nekajuridico.com.br";
const invitationId =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const maxBytes = 512;

// Strictly bound the body even when the request has no Content-Length.
async function parseInvitation(req: Request) {
  if (
    !req.headers.get("content-type")?.match(/^application\/json(?:;|$)/i) ||
    Number(req.headers.get("content-length")) > maxBytes
  )
    return;
  const reader = req.body?.getReader();
  if (!reader) return;
  const bytes = new Uint8Array(maxBytes);
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.length > maxBytes) {
        await reader.cancel();
        return;
      }
      bytes.set(value, size);
      size += value.length;
    }
    const data = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
    if (
      typeof data?.invitation_id === "string" &&
      invitationId.test(data.invitation_id) &&
      typeof data.token === "string" &&
      /^[a-f0-9]{64}$/.test(data.token) &&
      Object.keys(data).length === 2
    ) {
      return { id: data.invitation_id as string, token: data.token as string };
    }
  } catch {
    return;
  }
}

async function tokenHash(token: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export async function handleTeamInvite(
  req: Request,
  env: Env,
  request: typeof fetch = fetch,
) {
  const url = env("SUPABASE_URL")?.replace(/\/$/, "");
  const origin =
    url === production
      ? app
      : url === staging
        ? "https://neka-staging.pages.dev"
        : null;
  const allowed = origin && req.headers.get("origin") === origin;
  const headers = new Headers({
    "Cache-Control": "no-store",
    Vary: "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "authorization, apikey, content-type, x-client-info",
  });
  const result = (status: string, code = 200) =>
    Response.json({ status }, { headers, status: code });
  if (!allowed) return result("unavailable", 403);
  headers.set("Access-Control-Allow-Origin", origin);
  if (req.method === "OPTIONS")
    return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return result("unavailable", 405);
  const bearer = req.headers
    .get("authorization")
    ?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!bearer) return result("unavailable", 401);
  const input = await parseInvitation(req);
  if (!input) return result("unavailable", 400);
  const apiKey = env("NEKA_RESEND_KEY")?.trim();
  const from = env("NEKA_RESEND_FROM")?.trim();
  const anon = env("SUPABASE_ANON_KEY");
  const service = env("SUPABASE_SERVICE_ROLE_KEY");
  // Staging must never send invitations to real mailboxes.
  if (
    url !== production ||
    env("NEKA_INVITATION_EMAIL_ENABLED") === "false" ||
    !apiKey ||
    !from ||
    !anon ||
    !service
  )
    return result("unavailable");

  try {
    const options = {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
      global: {
        fetch: (resource: Parameters<typeof fetch>[0], init?: RequestInit) =>
          request(resource, {
            ...init,
            signal: init?.signal
              ? AbortSignal.any([init.signal, AbortSignal.timeout(5000)])
              : AbortSignal.timeout(5000),
            redirect: "error",
          }),
      },
    };
    const { auth } = createClient(url, anon, options);
    const { data, error } = await auth.getClaims(bearer);
    const claims = data?.claims;
    if (
      error ||
      !claims?.sub ||
      claims.role !== "authenticated" ||
      (claims.aal !== "aal1" && claims.aal !== "aal2")
    )
      return result("unavailable", 401);
    const account = await auth.getUser(bearer);
    if (
      account.error ||
      account.data.user?.id !== claims.sub ||
      !account.data.user.email_confirmed_at
    )
      return result("unavailable", 401);

    // A separate client uses the server credential only for these two private operations.
    const db = createClient(url, service, options);
    const { data: slot, error: reserveError } = await db.rpc(
      "reserve_team_invitation_email",
      {
        p_invitation_id: input.id,
        p_token_hash: await tokenHash(input.token),
        p_actor_id: claims.sub,
        p_aal: claims.aal,
      },
    );
    if (reserveError || !slot) return result("unavailable");
    if (slot.status === "limited" || slot.status === "duplicate")
      return result(slot.status);
    if (
      slot.status !== "reserved" ||
      typeof slot.email !== "string" ||
      typeof slot.expires_at !== "string" ||
      typeof slot.role !== "string"
    )
      return result("unavailable");

    const status = await sendInvitation(
      {
        invitationId: input.id,
        token: input.token,
        email: slot.email,
        role: slot.role,
        expiresAt: slot.expires_at,
        appOrigin: app,
        apiKey,
        from,
      },
      request,
    ).catch(() => "unknown");

    // An interrupted finalization leaves a reserved row. Its UI status becomes
    // unknown after two minutes. Never repeat the external request to fix a log.
    try {
      await db.rpc("finish_team_invitation_email", {
        p_invitation_id: input.id,
        p_status: status,
      });
    } catch {
      /* The provider's answer is still valid. */
    }
    return result(status);
  } catch {
    return result("unavailable", 503);
  }
}
