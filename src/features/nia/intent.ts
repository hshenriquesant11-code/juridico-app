// Multinomial Naive Bayes with add-one smoothing and equal class priors.
const corpus = {
  tarefas:
    "tarefa tarefas tarefa agendar lembrete agenda compromisso afazer prazo pendencia pendencias",
  documentos:
    "documento documentos localizar arquivo arquivos pdf anexo anexos localizar documento pasta",
  clientes: "cliente clientes cliente cadastrar cadastro pessoa contatos",
  leads: "lead leads lead prospect interessado origem captacao potencial",
  casos: "caso casos processo processos etapa andamento acao judicial",
  intimacoes:
    "intimacao intimacoes publicacao publicacoes diario djen notificacao",
  financeiro:
    "financeiro gastos saldo receita despesas entradas saidas pagamento caixa lancamentos",
};
const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z]+/)
    .filter(Boolean);
const vocab = new Set(words(Object.values(corpus).join(" ")));
const model = Object.entries(corpus).map(([topic, s]) => ({
  topic,
  tokens: words(s),
}));
export function classify(q: string) {
  if (q.length > 180 || /[0-9@:/]/.test(q)) return null;
  const tokens = [...new Set(words(q).filter((w) => vocab.has(w)))];
  if (!tokens.length) return null;
  const ranks = model
    .map(({ topic, tokens: sample }) => ({
      topic,
      score: tokens.reduce(
        (n, w) =>
          n +
          Math.log(
            (1 + sample.filter((t) => t === w).length) /
              (sample.length + vocab.size),
          ),
        0,
      ),
    }))
    .sort((a, b) => b.score - a.score);
  return ranks[0].score - ranks[1].score > 0.45 ? ranks[0].topic : null;
}
