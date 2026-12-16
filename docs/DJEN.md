# Intimações e prazos • piloto NEKA

A rota `/intimacoes` usa a assinatura do escritório, as permissões de equipe e os fatores de autenticação existentes. O responsável deve conferir as fontes oficiais, o destinatário e os prazos. As informações na caixa são compartilhadas entre os membros. A revisão interna não gera ciência no tribunal.

## Como apresentar

1. Em ambiente de teste, entre como proprietário de um escritório com assinatura ativa. Em **Intimações**, escolha **Acompanhar pela OAB**. Selecione a seccional e a inscrição autorizada. O acompanhamento de publicações públicas não exige CNPJ. Confirme a autorização para compartilhar as publicações com a equipe. Também é possível acompanhar um processo público pelo número CNJ em um caso já cadastrado.
2. Confira a última consulta. Compare tribunal, disponibilização, processo e certidão no [DJEN](https://comunica.pje.jus.br/). O mesmo ID recebido por dois filtros gera apenas um item. Confira eventual cancelamento. Ausência na lista não prova que não há comunicação. Uma inscrição ausente, diferente ou incompleta na fonte pode impedir a localização.
3. Abra **Agendar prazo**, dê um título e escolha a data já conferida pelo advogado. A tarefa aparece na agenda e em Tarefas. O vínculo ao caso depende da existência de acompanhamento pelo mesmo número. Um cancelamento não apaga a tarefa. A equipe precisa reavaliá-la. Marcar a publicação como conferida é uma ação independente.
4. Em **Ferramentas do escritório**, selecione um caso para registrar um andamento manual. Os últimos 50 registros ficam disponíveis para a equipe.
5. Uma pessoa física pode usar o portal oficial do Domicílio. Para pessoas jurídicas com habilitação, há um conector de listagem no ambiente de homologação do CNJ. Não abrir comunicações reais durante demonstrações.

## Alcance nacional da caixa

A consulta ao DJEN usa o número CNJ ou a inscrição com a respectiva seccional. Não envia filtro de tribunal. Cadastre cada inscrição suplementar separadamente. Use o número do processo como consulta complementar quando o diário não identificar a inscrição. Os filtros de tribunal e processo da caixa atuam somente sobre as intimações já recebidas pelo escritório, antes da paginação. Limpar os filtros mantém a escolha entre pendentes e conferidas.

O seletor reproduz as 93 siglas distintas do [catálogo do DJEN](https://comunicaapi.pje.jus.br/api/v1/comunicacao/tribunal) consultado em 16/12/2026. Inclui 27 TJs com o DF, 6 TRFs e 24 TRTs. Uma sigla no catálogo não comprova cobertura integral ou regularidade de envios. Revisar periodicamente as opções em `courts.ts`. Novas siglas continuam aparecendo na visão geral mesmo antes da revisão.

Para conferir andamentos, use a consulta do [Jus.br](https://www.jus.br/) nos sistemas integrados ou o portal do tribunal. O atalho não transfere o número do caso nem credenciais. Registre manualmente em Ferramentas do escritório. As intimações pessoais e o histórico de andamentos não são importados pela consulta ao DJEN.

Antes de liberar, comparar uma publicação pública autorizada por ramo e em UFs diferentes contra o diário, com a inscrição completa e pelo número CNJ. Conferir a identificação do órgão, atrasos, cancelamentos, duplicatas e isolamento entre escritórios. Manter conferência oficial paralela.

## Avisos por e-mail

Em **Ferramentas do escritório → Avisos dos tribunais por e-mail**, o proprietário, administrador ou advogado cola um trecho de texto de um aviso de processo público. O portal do tribunal é a referência para confirmar a origem do e-mail e o ato. A NEKA não abre links, não importa anexos, não verifica a autenticidade do remetente e não acessa caixas postais.

O navegador extrai um único número CNJ válido. O caso deve ter o número completo como protocolo ou um acompanhamento ativo daquele processo. Um vínculo ambíguo ou ausente impede a importação. A função `record_court_alert` confere novamente o vínculo, a assinatura e o papel no escritório. O texto livre do aviso permanece no navegador. O registro manual usa o número, caso, data do ato e uma categoria fixa. Uma segunda tentativa com o mesmo caso, processo, data e categoria não cria cópia. Se houver dois atos distintos com essa combinação, confira o histórico e use o formulário de movimentações manuais para o segundo. Não é criada tarefa, intimação ou ciência oficial. A movimentação pode gerar aviso para os usuários inscritos.

O [TRF1](https://www.trf1.jus.br/trf1/carta-servicos/trf-push), o [STJ](https://cartadeservicos.stj.jus.br/processos/movimentacao-processual-por-e-mail-sistema-push/) e o [TJSP no e-SAJ](https://www.tjsp.jus.br/Noticias/Noticia?codigoNoticia=82143) documentam serviços de aviso. O usuário deve conferir a disponibilidade para o seu sistema e realizar sua inscrição diretamente com o tribunal.

Teste em banco local descartável ou homologação com `supabase/tests/qa_court_alert_rollback.sql`. O ensaio cria duas organizações temporárias e simula oito órgãos em uma única transação com rollback. Confira os totais 8 intimações, 8 órgãos, 1 cancelamento e 2 movimentações. Aplique a migração `record_court_alert` antes do front-end. Para reverter a interface, restaure a versão anterior do front-end, preservando o histórico. Em caso de necessidade, revogue a execução da função para authenticated.

## Serviços externos

- A [API pública do DataJud](https://datajud-wiki.cnj.jus.br/api-publica/termo-uso/) restringe uso comercial nos itens 3.3 e 3.8. Nenhuma chamada é feita a ela. O Escavador fica adiado. Não há chamadas a ele nesta versão. Acompanhamentos por número CNJ também classificam outras publicações públicas do DJEN, como distribuição, decisão e edital, em Movimentações. Um item desses não vira intimação. A pesquisa pela OAB continua limitada às intimações. A integração não coleta o histórico completo dos sistemas dos tribunais.
- Para o [Domicílio](https://docs.pdpj.jus.br/servicos-negociais/domicilio-judicial-eletronico/), validar o vínculo do representante com a instituição, o tenant e o CPF de auditoria. Cadastrar em NEKA_CNJ_HML um array JSON privado com org, user, cpf, tenant, clientId e secret por vínculo. Usar somente credenciais de homologação, sem misturar instituições. A rota consulta a primeira página de até 50 itens dos últimos seis dias mediante ação do gestor autorizado. Exibe código, data e status de itens não sigilosos sem salvar o teor ou seguir links de documentos. Confirmar o comportamento com o CNJ antes de considerar produção. O [art. 20 da Resolução 455](https://atos.cnj.jus.br/atos/detalhar/4509) trata dos efeitos do acesso ao conteúdo, inclusive por API.
- Em **Meus avisos**, cada conta escolhe os próprios canais. E-mail exige endereço confirmado no Supabase Auth, chave de envio NEKA_RESEND_KEY e remetente verificado NEKA_RESEND_FROM. O SMTP de autenticação sozinho não habilita esta função. WhatsApp exige telefone brasileiro verificado no Auth, opt-in, API oficial, NEKA_WA_PHONE_ID, NEKA_WA_TOKEN, NEKA_WA_VERSION e NEKA_WA_TEMPLATE aprovado em pt_BR sem parâmetros. Exemplo de texto para submissão à Meta — “Você tem uma atualização na NEKA. Acesse sua conta para conferir a caixa de intimações e a agenda. Para deixar de receber estes avisos, desative o canal em Intimações.” Não cadastrar um telefone não verificado como confirmado.
- Avisos não incluem conteúdo processual. A fila registra nova intimação, alteração e lembrete na véspera da data cadastrada. Ativar o agendamento de entrega somente após testar destinatário e custo com uma conta controlada. Em caso de falha incerta, conferir o provedor antes de qualquer reenvio. Aceite pelo provedor não comprova recebimento.

## Meus avisos e conferência por caso

Na primeira visita, clique em **Escolher o que quero receber**. Salve o escritório inteiro ou até 500 casos e escolha intimações, movimentações e lembretes. A escolha afeta os próximos avisos individuais. Publicações pela OAB sem vínculo de acompanhamento ativo pelo número CNJ ficam de fora de uma seleção por caso. Para cobri-las, acompanhe o escritório inteiro. A caixa compartilhada continua disponível independentemente das preferências. A leitura pessoal não altera a conferência da equipe.

Em **Ferramentas do escritório → Movimentações processuais**, selecione o caso e a fonte. A equipe habilitada pode registrar um evento que conferiu e opcionalmente agendar uma tarefa. Um deferimento do Meu INSS exige confirmação no serviço autorizado. Para ações penais, confira o tribunal e, para execução penal, o SEEU quando aplicável. O sistema não acessa investigações restritas nem pede senhas dos portais. Não registre material sigiloso na área compartilhada. A data do lembrete é a véspera da tarefa em Brasília. A NEKA não calcula prazos legais.

## Instalação e verificação

Conferir todas as migrações até 20261216183600 inclusive. Validar também supabase/tests/qa_personal_alerts.sql em homologação com rollback. Antes disso, em banco local descartável, validar todas as migrações e rodar supabase/tests/djen_local.sql com rollback. Implantar sync-djen, judicial-center e send-judicial-alert com os módulos compartilhados e as configurações do repositório. A função judicial-center exige sessão válida, assinatura e o domínio configurado em NEKA_ALLOWED_ORIGINS. Todos os segredos ficam no servidor. Não usar variáveis VITE para eles.

Para o worker, gerar uma chave aleatória de 32 bytes em hexadecimal no Vault sob o nome neka_djen_worker_token. O hash é atualizado pelo administrador sem retornar a chave. Se NEKA_DJEN_WORKER_TOKEN estiver preenchido nas funções, ele terá prioridade e precisará coincidir com o Vault. Usar chaves distintas por ambiente.

```sql
update private.djen_gate set token_hash=(
 select encode(sha256(convert_to(decrypted_secret,'UTF8')),'hex')
 from vault.decrypted_secrets where name='neka_djen_worker_token'
);
```

Em homologação o job neka-djen-pilot usa pg_cron e pg_net por minuto, apenas se há acompanhamentos habilitados, elegíveis e devidos. Para reproduzir em outro ambiente, conferir a referência do projeto no arquivo de implantação em docs. O agendamento para send-judicial-alert é separado e fica desligado sem provedores. Quando autorizado, chamar via POST a cada minuto com o mesmo mecanismo de autenticação. Há uma reserva por execução. Não usar o token em texto simples em comandos ou em logs.

A primeira janela começa 13 dias antes do cadastro. A consulta seguinte revisita sete dias, com janelas de até 14 dias para recuperar atrasos. Meta de uma hora entre consultas por filtro, limite global teórico de 60 consultas por hora. A caixa atualiza a cada dois minutos enquanto aberta. Atrasos acima de duas horas aparecem na interface. Mais de cinco páginas de 100 itens, falha ou contrato inesperado interrompem o avanço. Um erro mantém a última janela concluída. Manter o piloto abaixo do limite e revisar diariamente as lacunas.

```sql
select count(*) filter(where failed) as falhas,
 count(*) filter(where coalesce(checked_at,created_at)<now()-interval '2 hours') as atrasados
from public.djen_watches where enabled;
select state,channel,count(*) from private.judicial_outbox group by state,channel;
```

Confirmar 403 sem credenciais, 204 com worker autorizado e fila vazia e conferir HTTP das execuções. Antes da produção, validar com intimação pública autorizada de referência do TJPA e de outro tribunal por OAB e por processo. Verificar a agenda, o isolamento e o consentimento por canal. Revisar FAQ, contrato, política de privacidade e retenção. Para pausar, usar cron.unschedule com o nome do job, suspender as funções e revogar segredos do ambiente correspondente. Preservar a base e comunicar eventuais lacunas.


## Ativação por ambiente

O agendamento interno de lembretes roda a cada 15 minutos. O segundo bloco de docs/alertas-agendamento.sql é opcional e requer autorização para entrega externa. Revisar a fila antes de ativar. O interruptor NEKA_ALERT_DELIVERY_ENABLED=true habilita os canais com provedor configurado. Para oferecer confirmação de celular, configurar também o provedor SMS no Auth e NEKA_SMS_ENABLED=true. A vinculação adiciona o telefone ao cadastro de autenticação. Em caso de interrupção, desligar o interruptor e suspender o agendamento externo.

Verificação por POST autenticado no worker send-judicial-alert com x-neka-operation igual a status mostra só os nomes dos canais configurados e ativos. Apenas na homologação, test-email com x-neka-test-account igual ao UUID da conta confirmada envia mensagem neutra com chave de idempotência por conta. Usar apenas com autorização do titular e conferir recebimento. Esse ensaio independe da fila e não homologa uma intimação judicial.
