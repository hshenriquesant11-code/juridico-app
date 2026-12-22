// Conjunto estático de uso comum do zxcvbn-ts. Nenhuma consulta a serviço
// externo. Apenas os dados públicos do dicionário permanecem em memória.
import { dictionary } from "@zxcvbn-ts/language-common";

const known = new Set(
  dictionary["passwords-common"].map((v) => v.toLowerCase()),
);

export function listedPassword(value: string) {
  const normalized = value.normalize("NFKC").toLowerCase().trim();
  if (known.has(normalized)) return true;
  // Também recusar uma base conhecida apenas enfeitada com datas e símbolos.
  const core = normalized.replace(/^[\d\p{P}\p{S}]+|[\d\p{P}\p{S}]+$/gu, "");
  return core.length >= 6 && known.has(core);
}
