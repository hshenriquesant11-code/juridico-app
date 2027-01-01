// Only copy authored here can reach the UI. Never render server details or hints.
const dependencies = {
  cases_client_organization_fkey: "cases",
  tasks_client_organization_fkey: "tasks",
  tasks_case_organization_fkey: "tasks",
  case_documents_client_organization_fkey: "documents",
  case_documents_case_client_organization_fkey: "documents",
  leads_converted_client_organization_fkey: "leads",
} as const;
const links = {
  cases: "Há casos vinculados a este cliente.",
  tasks: "Há tarefas vinculadas a este cadastro.",
  documents: "Há documentos vinculados a este cadastro.",
  leads: "A ficha está ligada ao contato que foi convertido em cliente.",
  other: "Outros registros dependem deste cadastro.",
};
function info(error: unknown) {
  const e =
    error && typeof error === "object"
      ? (error as { message?: unknown; code?: unknown })
      : {};
  return {
    msg: typeof e.message === "string" ? e.message : "",
    code: typeof e.code === "string" ? e.code : "",
  };
}
export function dependency(error: unknown): keyof typeof links | null {
  const { msg, code } = info(error);
  if (
    code !== "23503" &&
    !/foreign key constraint|chave estrangeira/i.test(msg)
  )
    return null;
  if (/insert or update|inserção ou atualização/i.test(msg)) return null;
  for (const [key, value] of Object.entries(dependencies))
    if (msg.includes(key)) return value;
  return "other";
}
const safe = new Set([
  "Não consegui confirmar o salvamento. Confira a lista antes de repetir.",
  "Não foi possível confirmar a alteração. Confira o acesso e atualize a lista.",
  "Esta especialidade já está habilitada no escritório.",
  "Esta especialidade não pode ser desativada porque existem casos vinculados a ela.",
  "Somente proprietários e administradores podem gerenciar especialidades.",
  "Sua sessão expirou. Entre novamente na NEKA.",
  "Nenhum escritório está selecionado.",
]);
export function operationError(
  error: unknown,
  fallback = "Não foi possível confirmar a operação. Atualize a lista antes de tentar novamente.",
) {
  const { msg, code } = info(error);
  const link = dependency(error);
  if (link) return links[link] + " Confira os vínculos antes de continuar.";
  if (safe.has(msg)) return msg;
  if (code === "23503" || /foreign key constraint/i.test(msg))
    return "O registro vinculado não está disponível. Atualize a lista e selecione um registro válido.";
  if (code === "23505" || /duplicate key/i.test(msg))
    return "Já existe um registro com esses dados. Procure o cadastro existente antes de repetir.";
  if (code === "42501" || /permission denied|row.level security/i.test(msg))
    return "Você não tem permissão para essa ação. Confirme o escritório selecionado ou peça acesso ao administrador.";
  if (
    ["PGRST301", "PGRST303", "28000"].includes(code) ||
    /jwt expired|invalid jwt/i.test(msg)
  )
    return "Sua sessão expirou. Entre novamente na NEKA.";
  if (code === "PGRST116" || code === "40001")
    return "Não foi possível confirmar a alteração. Confira o acesso e atualize a lista.";
  if (["23514", "23502", "22023", "22P02", "22001"].includes(code))
    return "Confira os campos obrigatórios, o formato e o tamanho dos dados antes de salvar.";
  if (
    /failed to fetch|networkerror|falha de conexão|load failed|timed? ?out/i.test(
      msg,
    ) ||
    code === "57014"
  )
    return "Falha de conexão. Verifique a internet e atualize os dados antes de repetir a ação.";
  return fallback;
}
