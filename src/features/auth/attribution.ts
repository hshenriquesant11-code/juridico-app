import type { SupabaseClient, User } from "@supabase/supabase-js";

// No user data in the arriving fragment. Never touch OAuth or recovery tokens.
const idPattern =
  /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const key = "neka:optional-attribution:v1";
const day = 24 * 60 * 60 * 1000;
type Pending = { visit: string; expires: number; account: string | null };

function allowed() {
  return (
    navigator.doNotTrack !== "1" &&
    !(navigator as Navigator & { globalPrivacyControl?: boolean })
      .globalPrivacyControl
  );
}
export function readVisit(hash: string) {
  const prefix = "#neka_visit=";
  const id = hash.startsWith(prefix) ? hash.slice(prefix.length) : "";
  return idPattern.test(id) && allowed() ? id : null;
}

// Only after opt-in. Email confirmations can open another tab on the same browser.
// OAuth returns to the original tab and should never attach to a later sign-in.
export function rememberVisit(visit: string | null, account: string | null) {
  try {
    const storage = account ? localStorage : sessionStorage;
    storage.removeItem(key);
    if (!visit || !idPattern.test(visit) || !allowed()) return;
    storage.setItem(
      key,
      JSON.stringify({
        visit,
        account,
        expires: Date.now() + (account ? day : 15 * 60 * 1000),
      }),
    );
  } catch {
    // Disabled browser storage must not affect signup.
  }
}

export async function attributeSignup(client: SupabaseClient, user: User) {
  if (!user.email_confirmed_at) return;
  for (const kind of ["sessionStorage", "localStorage"] as const) {
    try {
      const storage = window[kind];
      const raw = storage.getItem(key);
      if (!raw) continue;
      const pending: Pending = JSON.parse(raw);
      if (
        !allowed() ||
        !idPattern.test(pending.visit) ||
        !Number.isFinite(pending.expires) ||
        pending.expires <= Date.now() ||
        pending.expires > Date.now() + day
      ) {
        storage.removeItem(key);
        continue;
      }
      if (
        kind === "localStorage"
          ? pending.account !== user.id
          : pending.account !== null ||
            window.location.pathname !== "/auth/callback" ||
            !["google", "apple"].includes(user.app_metadata?.provider ?? "")
      )
        continue;
      const { error } = await client.rpc("link_site_signup", {
        p_visit: pending.visit,
      });
      if (!error && storage.getItem(key) === raw) storage.removeItem(key);
    } catch {
      // A blocked request or storage error never interrupts authentication.
    }
  }
}
