export const contextGuides: Record<
  string,
  { question: string; answer: string }
> = {
  "/": {
    question: "Por onde começo o dia?",
    answer:
      "Em “Suas tarefas”, confira o que vence primeiro. Use “Ver todas” para organizar os próximos compromissos.",
  },
  "/leads": {
    question: "Como transformo um contato em cliente?",
    answer:
      "Localize o contato e confira os dados antes de escolher “Converter”. Depois, use “Ver cliente” para abrir a ficha.",
  },
  "/leads/novo": {
    question: "O que registro no primeiro contato?",
    answer:
      "Informe o nome, um telefone ou e-mail, o assunto e a origem. Deixe dados sensíveis fora das notas e escolha “Salvar lead”.",
  },
  "/leads?origemCliente": {
    question: "Por que só vejo um contato?",
    answer:
      "O filtro mostra o contato que deu origem à ficha do cliente. Escolha “Ver todos os leads” para voltar à lista completa.",
  },
  "/clientes": {
    question: "Como preservar a ficha de um ex-cliente?",
    answer:
      "Abra “Gerenciar cadastro” e escolha “Inativar cliente”. Se a ficha já estiver inativa, o histórico está preservado e você pode reativá-la quando precisar.",
  },
  "/casos": {
    question: "Como encerro um caso sem perder o histórico?",
    answer:
      "Confira a referência e o cliente na linha do caso. Na coluna “Etapa”, escolha “Arquivado” para manter os registros.",
  },
  "/casos?vinculo": {
    question: "Preciso excluir os casos do cliente?",
    answer:
      "Você pode manter a ficha inativa com os casos vinculados. Arquivar o caso preserva esse vínculo e “Voltar ao cliente” abre a ficha.",
  },
  "/tarefas": {
    question: "Como registro um compromisso?",
    answer:
      "Em “Nova tarefa”, informe o título, o vencimento e a prioridade. Confira o prazo antes de escolher “Salvar tarefa”, pois a data serve apenas como lembrete.",
  },
  "/tarefas?doCaso": {
    question: "Quais tarefas pertencem a este caso?",
    answer:
      "A lista já mostra somente as tarefas vinculadas a este caso. Confira os vencimentos antes de usar “Limpar filtro” para voltar à agenda completa.",
  },
  "/tarefas?doCliente": {
    question: "Como volto a ver as outras tarefas?",
    answer:
      "A lista está filtrada por cliente. Escolha “Limpar filtro” para ver todas as tarefas sem alterar os vínculos.",
  },
  "/intimacoes": {
    question: "Como confiro uma publicação?",
    answer:
      "Na “Caixa do escritório”, confira o processo e o destinatário na certidão oficial. Se a publicação não aparecer, use “Consultar DJEN” e confira também o canal oficial do tribunal.",
  },
  "/documentos": {
    question: "Como comparo duas minutas?",
    answer:
      "Em “Comparar duas versões”, selecione dois PDFs. Confira qual versão é a anterior e verifique as mudanças nas páginas originais.",
  },
  "/documentos?filtrar": {
    question: "Por que só vejo alguns arquivos?",
    answer:
      "Esta lista mostra os arquivos vinculados ao cliente ou ao caso selecionado. Use “Ver todos os documentos” para retirar o filtro sem apagar arquivos.",
  },
  "/financeiro": {
    question: "Como registro honorários parcelados?",
    answer:
      "Em “Novo lançamento”, informe o valor total, o primeiro vencimento e o número de parcelas. Confira o tipo e a descrição antes de escolher “Salvar lançamento”.",
  },
  "/configuracoes": {
    question: "Como libero o acesso de um colega?",
    answer:
      "Em “Perfil e equipe”, escolha “Abrir gestão da equipe”. Depois que o colega aceitar o convite, o proprietário pode definir o acesso em “Permissões por seção”.",
  },
  "/configuracoes?aba=seguranca": {
    question: "Não reconheço uma sessão. O que faço?",
    answer:
      "Confira o dispositivo e o horário. Escolha “Encerrar outras sessões” e confirme. Depois troque a senha. Se quiser, ative o autenticador. Nunca compartilhe códigos, chaves ou o QR.",
  },
  "/configuracoes?aba=assinatura": {
    question: "Como evito gerar outra cobrança?",
    answer:
      "Confira a situação da assinatura antes de escolher um plano. Se já pagou, consulte a ativação e guarde o comprovante enquanto aguarda a confirmação.",
  },
  "/configuracoes?aba=conversoes": {
    question: "Onde os escritórios param no teste?",
    answer:
      "Filtre por “Período” e “Origem” e compare “Testes ativados”, “Primeiro uso” e “Primeira tarefa”. Abra “Como interpretar os números” para conferir o que cada etapa mede.",
  },
  "/ajuda": {
    question: "Como peço ajuda sem expor um cliente?",
    answer:
      "Em “Suporte, privacidade e cancelamento”, escolha “Falar com Henrique Santos”. Descreva a tela e a ação que tentou, sem enviar senhas, documentos ou dados de clientes.",
  },
  "/onboarding": {
    question: "Devo criar um escritório ou usar o convite?",
    answer:
      "Se recebeu um convite, abra o link com o e-mail convidado. Para criar seu próprio espaço, informe o nome e escolha “Criar escritório”.",
  },
  "/convite/aceitar": {
    question: "Qual conta uso para aceitar o convite?",
    answer:
      "Entre com o e-mail que recebeu o convite e confira a conta conectada. Se reconhece o escritório, escolha “Aceitar convite”.",
  },
  "/entrar": {
    question: "Esqueci minha senha. Como entro?",
    answer:
      "Escolha “Esqueceu sua senha?” e informe o e-mail da sua conta. Se você entra pelo Google, use a mesma conta Google de antes.",
  },
  "/cadastro": {
    question: "Como confirmo meu cadastro?",
    answer:
      "Depois de escolher “Criar conta”, procure a mensagem da NEKA no e-mail cadastrado e abra o link de confirmação. Confira também a pasta de spam.",
  },
  "/recuperar-senha": {
    question: "Como recebo o link de recuperação?",
    answer:
      "Confira o e-mail da conta e escolha “Enviar instruções”. Se a mensagem demorar, verifique a pasta de spam e mantenha o link em sigilo.",
  },
  "/redefinir-senha": {
    question: "Como salvo a nova senha?",
    answer:
      "Digite a mesma senha nos dois campos e escolha “Redefinir senha”. Se o link estiver indisponível, escolha “Solicitar novo link”.",
  },
};
