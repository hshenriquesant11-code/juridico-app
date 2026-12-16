# Intimações e prazos • piloto NEKA

A rota `/intimacoes` usa a assinatura do escritório, as permissões de equipe e os fatores de autenticação existentes. O responsável deve conferir as fontes oficiais, o destinatário e os prazos. As informações na caixa são compartilhadas entre os membros. A revisão interna não gera ciência no tribunal.

## Como apresentar

1. Em ambiente de teste, entre como proprietário de um escritório com assinatura ativa. Em **Intimações**, escolha **Acompanhar pela OAB**. Selecione a seccional e a inscrição autorizada. O acompanhamento de publicações públicas não exige CNPJ. Confirme a autorização para compartilhar as publicações com a equipe. Também é possível acompanhar um processo público pelo número CNJ em um caso já cadastrado.
2. Confira a última consulta. Compare tribunal, disponibilização, processo e certidão no [DJEN](https://comunica.pje.jus.br/). O mesmo ID recebido por dois filtros gera apenas um item. Confira eventual cancelamento. Ausência na lista não prova que não há comunicação. Uma inscrição ausente, diferente ou incompleta na fonte pode impedir a localização.
3. Abra **Agendar prazo**, dê um título e escolha a data já conferida pelo advogado. A tarefa aparece na agenda e em Tarefas. O vínculo ao caso depende da existência de acompanhamento pelo mesmo número. Um cancelamento não apaga a tarefa. A equipe precisa reavaliá-la. Marcar a publicação como conferida é uma ação independente.
4. Em **Ferramentas do escritório**, selecione um caso para registrar um andamento manual. Os últimos 50 registros ficam disponíveis para a equipe.
## Alcance nacional da caixa

A consulta ao DJEN usa o número CNJ ou a inscrição com a respectiva seccional. Não envia filtro de tribunal. Cadastre cada inscrição suplementar separadamente. Use o número do processo como consulta complementar quando o diário não identificar a inscrição. Os filtros de tribunal e processo da caixa atuam somente sobre as intimações já recebidas pelo escritório, antes da paginação. Limpar os filtros mantém a escolha entre pendentes e conferidas.

O seletor reproduz as 93 siglas distintas do [catálogo do DJEN](https://comunicaapi.pje.jus.br/api/v1/comunicacao/tribunal) consultado em 16/12/2026. Inclui 27 TJs com o DF, 6 TRFs e 24 TRTs. Uma sigla no catálogo não comprova cobertura integral ou regularidade de envios. Revisar periodicamente as opções em `courts.ts`. Novas siglas continuam aparecendo na visão geral mesmo antes da revisão.

Para conferir andamentos, use a consulta do [Jus.br](https://www.jus.br/) nos sistemas integrados ou o portal do tribunal. O atalho não transfere o número do caso nem credenciais. Registre manualmente em Ferramentas do escritório. As intimações pessoais e o histórico de andamentos não são importados pela consulta ao DJEN.

Em cada validação, comparar uma publicação pública autorizada por ramo e em UFs diferentes contra o diário, com a inscrição completa e pelo número CNJ. Conferir a identificação do órgão, atrasos, cancelamentos, duplicatas e isolamento entre escritórios. Manter conferência oficial paralela.

## Avisos por e-mail

Em **Ferramentas do escritório → Avisos dos tribunais por e-mail**, o proprietário, administrador ou advogado cola um trecho de texto de um aviso de processo público. O portal do tribunal é a referência para confirmar a origem do e-mail e o ato. A NEKA não abre links, não importa anexos, não verifica a autenticidade do remetente e não acessa caixas postais.

O navegador extrai um único número CNJ válido. O caso deve ter o número completo como protocolo ou um acompanhamento ativo daquele processo. Um vínculo ambíguo ou ausente impede a importação. A função `record_court_alert` confere novamente o vínculo, a assinatura e o papel no escritório. O texto livre do aviso permanece no navegador. O registro manual usa o número, caso, data do ato e uma categoria fixa. Uma segunda tentativa com o mesmo caso, processo, data e categoria não cria cópia. Se houver dois atos distintos com essa combinação, confira o histórico e use o formulário de movimentações manuais para o segundo. Não é criada tarefa, intimação, ciência ou alerta externo.

O [TRF1](https://www.trf1.jus.br/trf1/carta-servicos/trf-push), o [STJ](https://cartadeservicos.stj.jus.br/processos/movimentacao-processual-por-e-mail-sistema-push/) e o [TJSP no e-SAJ](https://www.tjsp.jus.br/Noticias/Noticia?codigoNoticia=82143) documentam serviços de aviso. O usuário deve conferir a disponibilidade para o seu sistema e realizar sua inscrição diretamente com o tribunal.

Teste em banco local descartável ou homologação com `supabase/tests/qa_court_alert_rollback.sql`. O ensaio cria duas organizações temporárias e simula oito órgãos em uma única transação com rollback. Confira os totais 8 intimações, 8 órgãos, 1 cancelamento e 2 movimentações. Aplique a migração `record_court_alert` antes do front-end. Para reverter a interface, restaure a versão anterior do front-end, preservando o histórico. Em caso de necessidade, revogue a execução da função para authenticated.


## Operação em produção

A versão pública usa somente consultas de intimações no DJEN, conferência humana, agenda e histórico manual. O indicador de pendências pertence ao escritório. Pessoas autorizadas no mesmo escritório compartilham a revisão. A equipe deve manter a conferência nos canais oficiais. Não há monitoramento universal de inquéritos nem acesso a atos sigilosos.

A função sync-djen usa um segredo exclusivo do ambiente no Vault. O agendamento em docs/djen-agendamento.sql aciona o serviço apenas se houver acompanhamento elegível e vencido. O intervalo previsto entre buscas por filtro é de uma hora, sujeito à fila e aos limites da fonte. A primeira consulta volta 13 dias. A interface aberta atualiza a cada dois minutos. Para interromper novas consultas, desative o agendamento neka-djen-pilot preservando o histórico.

A função judicial-center valida sessão, assinatura e vínculo. Responde exclusivamente à consulta de disponibilidade, com os recursos externos desativados. Não implante conectores de homologação ou disparadores de mensagens neste ambiente. O cadastro de avisos por e-mail depende da colagem de um trecho pelo usuário, sem acesso à caixa postal.

## Migrações

As versões de produção são 20261216180000 e 20261216180013. Em staging o mesmo SQL recebeu os identificadores 20261216154630 e 20261216170635, respectivamente. As duas comparações dos comandos armazenados foram idênticas. Use o histórico da branch correspondente ao ambiente. Nunca reaplique as duas migrações com outros nomes. Confirme a lista de versões e revise a simulação antes de qualquer atualização futura.

A verificação de 16/12/2026 comparou quatro publicações de 15/12/2026 no TJPA, TJSP, TRF1 e TRT8. Cada busca pela OAB e pelo número de processo retornou a referência esperada. Esses resultados não garantem cobertura de todas as publicações. Acompanhe a última consulta e as falhas, compare com a certidão oficial e revise tarefas se houver cancelamento.

## Meus avisos e conferência por caso

Na primeira visita, clique em **Escolher o que quero receber**. Salve o escritório inteiro ou até 500 casos e escolha intimações, movimentações e lembretes. A escolha afeta os próximos avisos individuais. Publicações pela OAB sem vínculo de acompanhamento ativo pelo número CNJ ficam de fora de uma seleção por caso. Para cobri-las, acompanhe o escritório inteiro. A caixa compartilhada continua disponível independentemente das preferências. A leitura pessoal não altera a conferência da equipe.

Em **Ferramentas do escritório → Movimentações processuais**, selecione o caso e a fonte. A equipe habilitada pode registrar um evento que conferiu e opcionalmente agendar uma tarefa. Um deferimento do Meu INSS exige confirmação no serviço autorizado. Para ações penais, confira o tribunal e, para execução penal, o SEEU quando aplicável. O sistema não acessa investigações restritas nem pede senhas dos portais. Não registre material sigiloso na área compartilhada. A data do lembrete é a véspera da tarefa em Brasília. A NEKA não calcula prazos legais.

Além de intimações, a pesquisa por número CNJ pode trazer outros registros públicos do DJEN como publicações de distribuição, decisões e editais. Eles aparecem em Movimentações. A consulta por OAB continua voltada às intimações. A cobertura depende do conteúdo publicado.

Em produção, a migração individual_alerts tem versão 20261216185442. Em staging é 20261216183600. Aplicar apenas uma vez após as duas versões próprias da produção. Implantar sync-djen com seus módulos compartilhados. Programar somente os avisos internos com o comando abaixo. Para pausar lembretes, suspender neka-personal-deadlines. Para reverter a interface e o coletor, restaurar a versão anterior e manter o histórico. Não há agendamento de entrega externa nesta versão.

```sql
select cron.schedule('neka-personal-deadlines','*/15 * * * *','select public.prepare_personal_deadlines()');
```
