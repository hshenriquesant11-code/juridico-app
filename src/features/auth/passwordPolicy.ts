// Verificação complementar no navegador. A lista é local e não consulta
// bancos de vazamentos. Compare a senha inteira, sem vetar palavras em frases.
const common = new Set([
  "senha",
  "minhasenha",
  "novasenha",
  "senhanova",
  "senhaforte",
  "senhasegura",
  "password",
  "passwords",
  "mypassword",
  "letmein",
  "welcome",
  "admin",
  "administrador",
  "administrator",
  "iloveyou",
  "euteamo",
  "brasil",
  "advogado",
  "advogada",
  "neka",
  "nekajuridico",
  "juridico",
  "advocacia",
  "senhadoescritorio",
  "senhapadrao",
  "senhatemporaria",
  "senhaprovisoria",
  "minhasenhasegura",
  "senhadeacesso",
  "alterarsenha",
  "changeme",
  "passwordadmin",
  "adminpassword",
  "escritorio",
]);

const sequences = [
  "abcdefghijklmnopqrstuvwxyz",
  "qwertyuiopasdfghjklzxcvbnm",
  "qwertyasdfghzxcvbn",
  "asdfghjkl",
  "qazwsxedcrfvtgbyhnujmikolp",
];

// A normalização é exclusiva da comparação. O valor enviado ao Auth mantém
// todos os caracteres originais, inclusive espaços e acentos.
function fold(value: string) {
  return value.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "");
}

function base(value: string) {
  return value
    .replace(/p[a@4][s$5]{2}w[o0]rd/g, "password")
    .replace(/[s$5][e3]nh[a@4]/g, "senha")
    .replace(/[\s!-/0-9:-@[-\x60{-~]/gu, "");
}

const repeated = /^(.{1,12})\1+$/u;

export function predictablePassword(password: string, email?: string) {
  const folded = fold(password);
  const letters = base(folded);
  if (
    common.has(letters) ||
    (letters.length >= 3 && sequences.some((run) => run.startsWith(letters))) ||
    repeated.test(folded) ||
    (letters.length >= 6 && repeated.test(letters))
  )
    return true;
  if (!email) return false;
  const address = fold(email);
  const account = base(address.split(/[+@]/, 1)[0]);
  return (
    letters === base(address) || (account.length >= 4 && letters === account)
  );
}

// Baixar a mesma lista estática da NEKA só depois de validar o formulário de
// senha nova. O login não depende deste carregamento. Não registrar a entrada.
export async function checkPasswordList(value: string) {
  try {
    const { listedPassword } = await import("./knownPasswords");
    return listedPassword(value)
      ? "Essa senha ou uma variação dela está na lista de senhas comuns. Escolha uma senha exclusiva."
      : null;
  } catch {
    return "Não foi possível carregar a lista de segurança. Atualize a página e tente novamente.";
  }
}
