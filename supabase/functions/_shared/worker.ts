import { createClient } from "@supabase/supabase-js";
export async function authorizedWorker(request: Request) {
  const supplied = request.headers.get("x-neka-djen");
  if (
    request.method !== "POST" ||
    !supplied ||
    supplied.length < 32 ||
    supplied.length > 256
  )
    return null;
  const secret = Deno.env.get("NEKA_DJEN_WORKER_TOKEN");
  if (secret && secret !== supplied) return null;
  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
  if (!secret) {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(supplied),
    );
    const hash = Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
    const { error, data } = await admin.rpc("verify_djen_worker", {
      p_digest: hash,
    });
    if (error || data !== true) return null;
  }
  return admin;
}
