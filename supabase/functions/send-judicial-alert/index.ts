import { authorizedWorker } from "../_shared/worker.ts";
import { available, active, deliver } from "../_shared/delivery.ts";
const env = (k: string) => Deno.env.get(k);
Deno.serve(async (request) => {
  const admin = await authorizedWorker(request);
  if (!admin) return new Response(null, { status: 403 });
  const op = request.headers.get("x-neka-operation");
  const channels = active(env);
  if (op === "status")
    return Response.json({ configured: available(env), active: channels });
  if (op) return new Response(null, { status: 400 });
  if (!channels.length) return new Response(null, { status: 204 });
  for (let i = 0; i < 5; i++) {
    const { data, error } = await admin.rpc("claim_judicial_alert", {
      p_channels: channels,
    });
    if (error) return new Response(null, { status: 503 });
    const a = data?.[0];
    if (!a) break;
    let state = "skipped";
    try {
      const { data: account, error: unavailable } =
        await admin.auth.admin.getUserById(a.account_id);
      if (unavailable) throw Error();
      const u = account.user;
      const { data: check, error: denied } = await admin.rpc(
        "alert_destination",
        { p_id: a.alert_id, p_account: a.account_id, p_channel: a.medium },
      );
      if (denied) throw Error();
      const dest =
        check &&
        (a.medium === "email"
          ? u.email_confirmed_at && u.email === check && u.email
          : check);
      if (
        dest &&
        channels.includes(a.medium) &&
        u.id === a.account_id &&
        !u.banned_until
      ) {
        await deliver(a, dest, env);
        state = "accepted";
      }
    } catch {
      state = "uncertain";
    }
    const result = await admin.rpc("close_judicial_alert", {
      p_alert: a.alert_id,
      p_state: state,
    });
    if (result.error || state === "uncertain")
      return new Response(null, { status: 503 });
    if (state === "accepted" && i < 4)
      await new Promise((resolve) => setTimeout(resolve, 600));
  }
  return new Response(null, { status: 204 });
});
