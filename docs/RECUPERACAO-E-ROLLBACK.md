# Recuperação e rollback da NEKA

## Escopo

Este procedimento cobre o banco, os objetos privados e a reversão da aplicação. Manter o inventário das cópias, seus hashes, os contatos dos responsáveis e as evidências de execução no registro privado de operação.

## Ensaio de recuperação

1. Registrar a origem, a versão do PostgreSQL e das extensões, a versão do pg_restore e o horário inicial. Preparar um destino descartável compatível com a origem. Confirmar que o destino é exclusivo do ensaio. Desativar cron, webhooks, e-mails e conexões de saída para o Asaas.
2. Conferir o SHA-256 do arquivo privado com Get-FileHash no Windows e inspecionar o índice com pg_restore --list. Preparar as dependências e os papéis requeridos pelo índice.
3. Em um PostgreSQL local isolado com extensões Supabase compatíveis, preparar os papéis padrão necessários e usar o banco `postgres` quando `pg_cron` estiver configurado com `cron.database_name=postgres`. Executar `pg_restore --no-owner --no-acl --exit-on-error --single-transaction` e registrar o código de saída e as falhas. Essas opções servem à conferência do conteúdo, pois omitem proprietários e concessões de acesso originais. Não usar o banco resultante para atender clientes. Para uma nova tentativa após sucesso, preparar outro destino limpo.
4. Conferir tabelas, contagens, relacionamentos de escritórios, permissões, RLS e assinaturas. Validar isolamento com contas sintéticas. Manter dados de clientes fora do relatório.
5. Recuperar separadamente os objetos privados do Storage e conferir nomes, hashes e vínculos com o banco. Em um inventário vazio, registrar zero e testar o procedimento usando um documento sintético em ensaio separado.
6. Registrar o tempo efetivo, o último dado recuperado, as divergências e a decisão do responsável. A aprovação permanece pendente até haver evidência de execução.

## Falha após uma publicação

Registrar previamente o SHA, o deploy no Cloudflare Pages, as versões das Edge Functions, o inventário de migrações e a última cópia recuperável. Durante o incidente, suspender as escritas ou contratações afetadas e preservar a fila de webhooks para conciliação.

No Pages, escolher o último deploy bem-sucedido compatível com o banco. Restaurar as funções a partir do commit correspondente. Se o cliente antigo for incompatível com o aceite ou o segundo fator, manter a operação afetada em manutenção. Preservar tabelas e lançamentos. Ensaiar a correção do banco em ambiente isolado e quantificar as gravações posteriores antes de decidir sobre retorno a um backup.

Antes da reabertura, verificar autenticação, isolamento entre escritórios, documentos, totais financeiros e reconciliação das cobranças. Registrar o responsável e o resultado.

## Evidência do ensaio real

| Campo | Situação |
| --- | --- |
| Data e destino da restauração | 10 de dezembro de 2026; contêiner Docker local `supabase_db_NEKA-restore-lab`, isolado dos projetos hospedados |
| Origem | Arquivo `NEKA-producao-2026-12-04.dump`, formato customizado, 837 entradas, PostgreSQL de origem 17.12, gerado com pg_dump 18.7; SHA-256 verificado anteriormente: `7316054cb055ad0a40e37dcf91e3204f82b8cf0d9353fbdb2c692e1a776d5b1b` |
| Resultado de pg_restore | Comando final `pg_restore -U supabase_admin -d postgres --no-owner --no-acl --single-transaction --exit-on-error /tmp/neka.dump` voltou ao prompt sem erro. Não foi capturado código de saída numérico. Tentativas anteriores falharam por `pg_cron` restrito ao banco postgres e ausência dos papéis postgres, service_role e authenticated; foram criados esses papéis e anon somente no laboratório. |
| Dados recuperados | organizations 1; profiles 1; organization_members 1; practice_area_catalog 11; billing_webhook_events 11; auth.users 1. Comparadas às contagens conhecidas do dump para essas tabelas. |
| Integridade observada | 14 tabelas públicas; 14 com RLS ativo; 0 membros sem escritório; storage.objects 0. Políticas RLS existem, mas ainda não houve teste de isolamento entre contas autenticadas no destino. |
| Storage | Banco registra 0 objetos; não foi feito ensaio de recuperação de um arquivo sintético nem verificação de cópias externas de objetos. |
| Ponto recuperado e tempo de recuperação | Dump criado em 4 de dezembro de 2026, 15:24:46 UTC; tempo total não medido. Dados posteriores a esse ponto não estão cobertos por este arquivo. |
| Decisão de reabertura | Pendente. Esta foi uma inspeção local de conteúdo, sem restauração operacional completa de Auth/Storage/serviços, sem permissões originais (`--no-acl --no-owner`) e sem teste de escrita, isolamento ou recuperação ponta a ponta. |

## Ensaio parcial em 9 de dezembro de 2026

O arquivo customizado foi aberto com pg_restore 17.12, e o SHA-256 local correspondeu ao registro privado. Em instância PostgreSQL 19 isolada, a restauração integral interrompeu na criação de pg_cron, extensão indisponível nesse destino. Em outro ensaio local, as seis tabelas públicas que continham linhas foram recuperadas sobre a linha de base do esquema e nove migrações posteriores foram aplicadas sem perda das contagens dessas tabelas. O ensaio parcial não incluiu Auth, Storage, funções e extensões gerenciadas pelo Supabase.

Próxima etapa necessária: restaurar em um destino isolado com extensões compatíveis com Supabase e validar arquivos privados. Registrar código de saída, RLS, contagens, integridade de objetos e tempo medido antes de marcar a recuperação integral como aprovada.

## Próximas verificações para liberação

1. Repetir o ensaio com medição de tempo e coleta automática do código de saída; verificar contagens de todas as tabelas de negócio, chaves estrangeiras, versões de migração, extensões e comportamento de RLS com duas contas sintéticas de escritórios distintos.
2. Confirmar se existe inventário externo de objetos privados do Storage; executar cópia, restauração e download de um arquivo sintético sem utilizar documentos de clientes.
3. Ensaiar Auth, funções, webhook e cobrança em staging com conta e escritório descartáveis e fluxo financeiro controlado; registrar resultado e rollback.
4. Antes de publicar para clientes, revisar configurações e segredos de produção, domínio/TLS, monitoramento, backup recorrente, suporte e os fluxos de assinatura, cancelamento e reembolso. O dump local não substitui esses testes.
