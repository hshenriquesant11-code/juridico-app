# Recuperação e rollback da NEKA

## Escopo

Este procedimento cobre o banco, os objetos privados e a reversão da aplicação. Manter o inventário das cópias, seus hashes, os contatos dos responsáveis e as evidências de execução no registro privado de operação.

## Ensaio de recuperação

1. Registrar a origem, a versão do PostgreSQL e das extensões, a versão do pg_restore e o horário inicial. Preparar um destino descartável compatível com a origem. Confirmar que o destino é exclusivo do ensaio. Desativar cron, webhooks, e-mails e conexões de saída para o Asaas.
2. Conferir o SHA-256 do arquivo privado com Get-FileHash no Windows e inspecionar o índice com pg_restore --list. Preparar as dependências e os papéis requeridos pelo índice.
3. Configurar um serviço PostgreSQL local chamado neka_restore apontando exclusivamente ao banco descartável. Usar pg_restore --exit-on-error --single-transaction --dbname=service=neka_restore com o caminho do dump. Registrar o código de saída e as falhas. Para uma nova tentativa, preparar outro destino limpo.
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
| Data e destino da restauração | Pendente |
| Resultado de pg_restore | Pendente |
| Conferência do banco e dos objetos | Pendente |
| Ponto recuperado e tempo de recuperação | A medir |
| Decisão de reabertura | Pendente |

## Ensaio parcial em 9 de dezembro de 2026

O arquivo customizado foi aberto com pg_restore 17.12, e o SHA-256 local correspondeu ao registro privado. Em instância PostgreSQL 19 isolada, a restauração integral interrompeu na criação de pg_cron, extensão indisponível nesse destino. Em outro ensaio local, as seis tabelas públicas que continham linhas foram recuperadas sobre a linha de base do esquema e nove migrações posteriores foram aplicadas sem perda das contagens dessas tabelas. O ensaio parcial não incluiu Auth, Storage, funções e extensões gerenciadas pelo Supabase.

Próxima etapa necessária: restaurar em um destino isolado com extensões compatíveis com Supabase e validar arquivos privados. Registrar código de saída, RLS, contagens, integridade de objetos e tempo medido antes de marcar a recuperação integral como aprovada.
