import { authorizedWorker } from "../_shared/worker.ts";
import {
  deliver,
  enabledChannels,
  deliveryChannels,
} from "../_shared/judicial.ts";
const env = (key: string) => Deno.env.get(key);
Deno.serve(async (request) => {
  const admin = await authorizedWorker(request);
  if (!admin) return new Response(null, { status: 403 });
  const op = request.headers.get("x-neka-operation");
  if (op === "status")
    return Response.json({
      configured: enabledChannels(env),
      active: deliveryChannels(env),
    });
  // Internal, authenticated staging check. No client-provided message, link or recipient address.
  if (op === "test-email") {
    if (
      env("SUPABASE_URL")?.replace(/\/$/, "") !==
      "https://ypmyhdozqneuchtvhygm.supabase.co"
    )
      return new Response(null, { status: 403 });
    if (!enabledChannels(env).includes("email"))
      return new Response(null, { status: 424 });
    const account = request.headers.get("x-neka-test-account") ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(account))
      return new Response(null, { status: 400 });
    try {
      const { data, error } = await admin.auth.admin.getUserById(account);
      const u = data?.user;
      if (
        error ||
        !u?.email_confirmed_at ||
        !u.email ||
        u.banned_until ||
        u.id !== account
      )
        return new Response(null, { status: 403 });
      await deliver(
        { medium: "email", topic: "test", alert_id: "test-" + u.id },
        u.email,
        env,
      );
      return new Response(null, { status: 202 });
    } catch {
      return new Response(null, { status: 502 });
    }
  }
  if (op) return new Response(null, { status: 400 });
  const channels = deliveryChannels(env);
  if (!channels.length) return new Response(null, { status: 204 });
  const { data, error } = await admin.rpc("claim_judicial_alert", {
    p_channels: channels,
  });
  if (error) return new Response(null, { status: 503 });
  const alert = data?.[0];
  if (!alert) return new Response(null, { status: 204 });
  let state: string;
  try {
    const { data: account, error: authError } =
      await admin.auth.admin.getUserById(alert.account_id);
    if (authError) throw new Error();
    const u = account.user;
    const dest =
      alert.medium === "email"
        ? u.email_confirmed_at && u.email
        : u.phone_confirmed_at && u.phone?.replace(/^\+/, "");
    if (dest && !u.banned_until) {
      await deliver(alert, dest, env);
      state = "accepted";
    } else state = "skipped";
  } catch {
    state = "uncertain";
  }
  const result = await admin.rpc("close_judicial_alert", {
    p_alert: alert.alert_id,
    p_state: state,
  });
  return new Response(null, {
    status: result.error || state === "uncertain" ? 503 : 204,
  });
});
