type Invitation = {
  invitationId: string;
  token: string;
  email: string;
  role: string;
  expiresAt: string;
  appOrigin: string;
  apiKey: string;
  from: string;
};

const roles = new Map([
  ["admin", "Administrador"],
  ["lawyer", "Advogado"],
  ["collaborator", "Colaborador"],
]);

// Accept one mailbox only, never a display name or a list of recipients.
function validMailbox(value: string) {
  if (value.length > 254) return false;
  const [local, domain, extra] = value.split("@");
  return (
    extra === undefined &&
    local.length <= 64 &&
    /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i.test(
      local,
    ) &&
    !!domain &&
    domain.includes(".") &&
    domain
      .split(".")
      .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  );
}

function message(role: string, url: string, expiry: Date) {
  const date = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(expiry);
  const heading = "Seu convite para a equipe";
  const intro = `Um escritório convidou você para participar da equipe na NEKA com a função de ${role}.`;
  const action =
    "Entre ou crie sua conta com o mesmo e-mail que recebeu este convite. Depois, selecione “Aceitar convite”.";
  const deadline = `Válido até ${date} (horário de Brasília).`;
  const note =
    "Este link é pessoal. Não o encaminhe. Se você não esperava este convite, ignore a mensagem.";
  return {
    subject: "NEKA · Convite para participar de uma equipe",
    text: [heading, intro, action, url, deadline, note].join("\n\n"),
    html: `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${heading}</title>
  </head>
  <body style="margin:0;padding:24px 12px;background:#f5f5fa;color:#292942;font:16px/1.55 Arial,sans-serif">
    <div style="margin:auto;max-width:488px;padding:28px 24px;border:1px solid #ececf2;border-radius:16px;background:#fff">
      <div style="font-weight:bold;font-size:26px;letter-spacing:-1px"><img src="${new URL(url).origin}/apple-touch-icon.png?v=2" width="32" height="32" alt="" style="vertical-align:middle;margin-right:8px">neka<span style="color:#7772d4">.</span></div>
      <h1 style="font-size:23px;line-height:1.3;margin:24px 0 16px">${heading}</h1>
      <p>${intro}</p>
      <p>${action}</p>
      <p style="margin:24px 0 12px"><a href="${url}" style="display:inline-block;padding:13px 20px;background:#605bb9;border-radius:9px;color:#fff;text-decoration:none;font-weight:bold">Abrir convite na NEKA</a></p>
      <p style="font-size:14px;color:#53536b">${deadline}</p>
      <p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #ececf2;color:#53536b;font-size:14px">${note}</p>
    </div>
  </body>
</html>`,
  };
}

export async function sendInvitation(
  input: Invitation,
  request: typeof fetch = fetch,
): Promise<"sent" | "failed" | "unknown"> {
  const { invitationId, token, email, appOrigin, apiKey, from } = input;
  const role = roles.get(input.role);
  const expiry = new Date(input.expiresAt);
  if (
    !role ||
    !(expiry.getTime() > Date.now()) ||
    !validMailbox(email) ||
    !/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(
      invitationId,
    ) ||
    !/^[\da-f]{64}$/.test(token) ||
    !apiKey ||
    /\s/.test(apiKey) ||
    !from.trim() ||
    /[\r\n]/.test(from) ||
    (appOrigin !== "https://app.nekajuridico.com.br" &&
      appOrigin !== "https://neka-staging.pages.dev")
  )
    return "failed";

  // Only fixed origins, a hex token, static labels and a formatted date enter the template.
  const url = `${appOrigin}/convite/aceitar#token=${token}`;
  try {
    const response = await request("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + apiKey,
        "Idempotency-Key": "neka/team-invites/" + invitationId,
      },
      body: JSON.stringify({
        from,
        to: [email],
        ...message(role, url, expiry),
      }),
      signal: AbortSignal.timeout(8000),
      redirect: "error",
    });
    if (!response.ok) {
      return response.status >= 400 &&
        response.status < 500 &&
        ![408, 409].includes(response.status)
        ? "failed"
        : "unknown";
    }
    const result = await response.json();
    return typeof result?.id === "string" && result.id.trim()
      ? "sent"
      : "unknown";
  } catch {
    // The provider may have accepted the email even if its response was lost.
    return "unknown";
  }
}
