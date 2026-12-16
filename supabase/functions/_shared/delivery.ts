type Env = (key: string) => string | undefined;
export const prod = "https://hseympfpcqcygdygiafj.supabase.co";
export function waNumber(env: Env) {
  const n = env("NEKA_WA_NUMBER") ?? "";
  return env("NEKA_WA_ENABLED") === "true" &&
    /^55[1-9]\d{9,10}$/.test(n) &&
    env("NEKA_WA_APP_SECRET") &&
    (env("NEKA_WA_VERIFY_TOKEN")?.length ?? 0) >= 32 &&
    env("NEKA_WA_TOKEN") &&
    /^\d+$/.test(env("NEKA_WA_PHONE_ID") ?? "") &&
    /^v\d+\.0$/.test(env("NEKA_WA_VERSION") ?? "") &&
    /^[a-z0-9_]+$/.test(env("NEKA_WA_TEMPLATE") ?? "")
    ? n
    : null;
}
export function available(env: Env) {
  const channels: string[] = [];
  if (env("NEKA_RESEND_KEY") && env("NEKA_RESEND_FROM")) channels.push("email");
  if (waNumber(env)) channels.push("whatsapp");
  return channels;
}
export function active(env: Env) {
  const flag = env("NEKA_ALERT_DELIVERY_ENABLED");
  return flag === "true" ||
    (!flag && env("SUPABASE_URL")?.replace(/\/$/, "") === prod)
    ? available(env)
    : [];
}
export type Alert = {
  alert_id: string;
  medium: "email" | "whatsapp";
  topic: "deadline" | "notice" | "movement" | "test";
};
export async function deliver(
  alert: Alert,
  destination: string,
  env: Env,
  request = fetch,
) {
  const email = alert.medium === "email";
  if (
    !available(env).includes(alert.medium) ||
    !(email
      ? /^[^\s@]+@[^\s@]+$/.test(destination)
      : /^55[1-9]\d{9,10}$/.test(destination))
  )
    throw Error("Channel unavailable");
  const url = email
    ? "https://api.resend.com/emails"
    : "https://graph.facebook.com/" +
      env("NEKA_WA_VERSION") +
      "/" +
      env("NEKA_WA_PHONE_ID") +
      "/messages";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: "Bearer " + env(email ? "NEKA_RESEND_KEY" : "NEKA_WA_TOKEN"),
  };
  if (email) headers["Idempotency-Key"] = "neka/alerts/" + alert.alert_id;
  const web =
    env("SUPABASE_URL")?.replace(/\/$/, "") === prod
      ? "https://app.nekajuridico.com.br"
      : "https://neka-staging.pages.dev";
  const message = {
    deadline: "Confira uma tarefa com vencimento previsto para amanhã.",
    notice: "Há uma atualização na caixa de intimações.",
    movement: "O histórico de um caso foi atualizado.",
    test: "Este é o teste autorizado do canal de avisos da NEKA. Nenhuma providência é necessária.",
  }[alert.topic];
  const body = email
    ? {
        from: env("NEKA_RESEND_FROM"),
        to: [destination],
        subject:
          alert.topic === "test"
            ? "NEKA · Teste de avisos em produção"
            : "NEKA · Você tem uma atualização",
        text:
          alert.topic === "test"
            ? message
            : message +
              "\n\nAbra a NEKA para conferir os detalhes e verifique as fontes oficiais.\n" +
              web +
              "/intimacoes\n\nPara parar de receber estes e-mails, abra Intimações → Meus avisos, desmarque o e-mail e salve.",
      }
    : {
        messaging_product: "whatsapp",
        to: destination,
        type: "template",
        template: {
          name: env("NEKA_WA_TEMPLATE"),
          language: { code: "pt_BR" },
        },
      };
  const res = await request(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(9000),
    redirect: "error",
  });
  if (!res.ok) throw Error("Delivery rejected");
  const data = await res.json();
  if (!(email ? data.id : data.messages?.[0]?.id)) throw Error("Unconfirmed");
}
