# NEKA e NIA 1.7 · homologação

## Conta

Em Configurações → Segurança, cada pessoa vê até dez sessões próprias, com a atual primeiro. A data é a de início, na hora local. O tipo de aparelho é uma estimativa do navegador. A sessão pode estar ociosa. A autenticação em duas etapas é opcional. Uma vez configurada, continua exigida.

A saída remota usa o escopo `others` do Supabase. O banco confere a existência e a validade da sessão nos controles que usam `private.session_has_required_aal`. Outros serviços podem aceitar um token já emitido até expirar. Uma página em segundo plano pode estar desatualizada.

O aviso na aplicação aparece quando outra sessão da própria conta começou há menos de 24 horas ou quando houve pedidos para 10 documentos distintos do escritório em 10 minutos. Verificação na abertura, ao retomar a aba e a cada dois minutos com a tela ativa. Um aviso indica que vale conferir. Em caso de dúvida, encerrar as outras sessões, trocar a senha e contatar o suporte sem mandar códigos, documentos ou chaves.

## Arquivos

A autorização por sessão para leitura no Storage dura 60 segundos. As políticas anteriores continuam obrigatórias. O link temporário solicitado pela aplicação dura 60 segundos e pode sobreviver à saída até o vencimento. Um registro é uma autorização, sem comprovação de entrega ou da finalidade declarada pelo navegador. O histórico pessoal mostra no máximo dez registros do escritório. O acesso interno fica restrito. A limpeza diária elimina autorizações com mais de 90 dias. Há um limite de 120 autorizações por conta por minuto. A análise de PDF local continua no dispositivo.

## Recuperação

O instalador privado para Windows é distribuído separadamente. A tarefa diária usa a conta do Windows conectada, PostgreSQL 17 ou posterior, Node 22 ou posterior e a conexão de sessão da homologação. Não registrar credenciais no Git, em variáveis Vite, nos logs ou no chat. Usar credenciais exclusivas da homologação, restringir o acesso à máquina e manter a chave de recuperação fora dela. Em caso de perda ou exposição, rotacionar as credenciais e verificar as cópias preservadas.

O programa `scripts/rescue.mjs` cifra o dump PostgreSQL, os objetos e o inventário antes de finalizar uma pasta. Confere se os objetos publicados existem, compara inventários antes e depois e valida o arquivo com pg_restore. Usar conexão TLS com verificação de identidade. A previsão para o piloto é um bucket privado, até 32 MiB de objetos por rodada. Divergências, tipos de caminho desconhecidos ou limite excedido interrompem a cópia. Não há exclusão automática de cópias anteriores. Conferir espaço, cotas e resultados regularmente.

No modo Recover, uma pasta nova recebe o dump e os arquivos privados descriptografados. Mantê-la restrita. Seguir RECUPERACAO-E-ROLLBACK.md para restaurar em laboratório descartável com extensões compatíveis e reimportar os arquivos no Storage. Não restaurar sobre um projeto em uso. Configuração de serviços, segredos, papéis globais e credenciais externas não são recuperados pelo dump.

O ensaio semanal e `npm run test:recovery` usam PostgreSQL local descartável com dados e bytes sintéticos. Testam cópia, restauração, RLS, vínculo, chave incorreta, adulteração e falhas de inventário. A verificação de cada cópia e o ensaio sintético não substituem o ensaio restrito com uma cópia real em ambiente Supabase compatível.

## Verificação e reversão

- Rodar npm test, npm run test:db, npm run test:recovery, npm run lint, npm run format:check, npm run build e npm audit. O CI Linux também executa o ensaio durante os testes de banco.
- Verificar as políticas e as permissões com dois escritórios fictícios, uma sessão expirada e um fator opcional ativado. Registrar apenas resultados agregados.
- Em caso de falha, suspender a publicação e voltar ao cliente anterior em conjunto com a remoção da política restritiva `neka_document_request_required` em migração revisada. Preservar as políticas originais, registros, identificadores de novidades e o agendamento de retenção. Se o problema for a verificação da sessão, restaurar a definição anterior de `private.session_has_required_aal` a partir da migração de MFA e reconferir o bloqueio dos fatores já cadastrados. Acompanhar erros de autorização antes de reabrir.
- A revisão de controles é interna. Uma auditoria independente exige avaliação separada.
