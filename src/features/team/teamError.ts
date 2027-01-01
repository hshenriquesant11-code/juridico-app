type Step =
  | "members"
  | "invitations"
  | "create"
  | "accept"
  | "role"
  | "remove"
  | "revoke"
  | "sections";
const fallback: Record<Step, string> = {
  members:
    "Não foi possível consultar os membros. Confira a conexão e clique em Atualizar na lista da equipe.",
  invitations:
    "Não foi possível consultar os convites. Clique em Atualizar em Convites recentes antes de reenviar.",
  create:
    "Não foi possível confirmar a criação do convite. Atualize os convites recentes antes de enviar outro.",
  accept:
    "Não foi possível confirmar o aceite. Confira se o escritório já aparece na sua conta antes de pedir outro convite.",
  role: "Não foi possível confirmar a nova função. Atualize a lista de membros para conferir as permissões.",
  remove:
    "Não foi possível confirmar a remoção. Atualize a lista de membros para verificar quem ainda tem acesso.",
  revoke:
    "Não foi possível confirmar a revogação. Atualize os convites recentes para verificar se o link continua válido.",
  sections:
    "Não foi possível confirmar as permissões. Feche e reabra esta seção para verificar o acesso atual.",
};

// A resposta pode conter nomes, tokens ou detalhes do banco. Use só textos locais.
export function teamError(cause: unknown, step: Step): string {
  const error =
    cause && typeof cause === "object"
      ? (cause as { message?: unknown; code?: unknown })
      : {};
  const msg =
    typeof error.message === "string" ? error.message.toLowerCase() : "";
  if (msg.includes("verificação em duas etapas"))
    return "Conclua a verificação em duas etapas e tente novamente.";
  if (error.code === "PGRST301" || msg.includes("jwt expired"))
    return "Sua sessão expirou. Entre de novo na NEKA antes de continuar.";
  if (step === "accept") {
    if (msg.includes("outro e-mail"))
      return "Este convite foi enviado para outro endereço. Entre com a conta que usa o e-mail convidado.";
    if (msg.includes("expirou"))
      return "Este convite expirou. Peça ao proprietário do escritório para gerar outro.";
    if (msg.includes("convite não") || msg.includes("convite inválido"))
      return "Este link não está disponível. Confira se já entrou no escritório ou peça um novo convite.";
  }
  if (msg.includes("assinatura vigente"))
    return "Peça ao proprietário que confira o plano em Configurações → Assinatura antes de continuar.";
  if (/limite de \d+ membros/.test(msg))
    return "A equipe atingiu o limite de vagas. Peça ao proprietário que confira os membros e os convites pendentes.";
  if (step === "create" && msg.includes("já pertence à equipe"))
    return "Esse e-mail já faz parte da equipe. Confira a lista de membros antes de convidar outra pessoa.";
  if (step === "create" && msg === "sem autorização para convidar.")
    return "Sem autorização para convidar.";
  if (step === "revoke" && msg.includes("convites pendentes"))
    return "Só é possível revogar convites pendentes. Atualize os convites recentes.";
  if (
    error.code === "42501" ||
    msg.includes("sem permissão") ||
    msg.includes("somente o proprietário")
  )
    return "Sua conta não tem permissão para esta ação. Peça ao proprietário que confira sua função na equipe.";
  return fallback[step];
}
