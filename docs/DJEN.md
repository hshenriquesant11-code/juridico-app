# Intimações públicas no DJEN • piloto

Rota `/intimacoes` da NEKA. Acompanhamento voluntário por processo em escritórios com assinatura vigente. Uma publicação pode se destinar a outra parte. O advogado precisa conferir a certidão, o destinatário, as datas e os canais oficiais. Marcar como conferida vale apenas para a lista compartilhada do escritório. A NEKA não calcula prazos, não acessa o Domicílio Judicial Eletrônico e não protocola ciência.

## Homologação

1. Usar ambiente de testes isolado. Executar `npm run lint`, `npm run format:check`, `npm run test` e `npm run build`. Conferir a migração 20261216120000 com o histórico da base. Rodar `supabase/tests/djen_local.sql` só na base local descartável com as migrações aplicadas. O ensaio faz rollback. Nunca executar esse teste na base de clientes.
2. Aplicar a migração no ambiente de homologação. Configurar o segredo da função `NEKA_DJEN_WORKER_TOKEN` com 32 bytes aleatórios em hexadecimal e registrar o mesmo valor no Vault como `neka_djen_worker_token`. Usar valores diferentes por ambiente. Registrar somente a referência de 20 caracteres do projeto no Vault como `neka_djen_project_ref`. Manter o acesso ao Vault restrito. Usar os painéis de segredos, sem registrar valores em SQL, histórico do terminal, frontend ou logs.
3. Implantar `sync-djen` no projeto confirmado, com a configuração em `supabase/config.toml`. A função valida o segredo dedicado no cabeçalho. Validar 403 sem o segredo e 204 com segredo e fila vazia. Implantar o frontend de teste. Ativar Cron e pg_net e instalar o agendamento abaixo somente nesse projeto. As credenciais administrativas ficam no servidor.
4. Selecionar um caso de teste com número CNJ público autorizado e intimação conhecida disponibilizada nos últimos 14 dias, de preferência do TJPA. Conferir manualmente em [Consulta Pública](https://comunica.pje.jus.br/) e comparar número, ID, tribunal, órgão, data de disponibilização e certidão. Confirmar que a mesma intimação não se duplica após nova leitura e que o contador muda com a revisão. Repetir com outro tribunal e outro escritório. Não usar processo sigiloso. Dados e metadados do caso são restritos ao escritório.
5. Validar os campos do provedor, especialmente meio D, tipo Intimação, ativo, count e datas. Interromper a liberação se uma comunicação conhecida faltar ou a API responder de forma inesperada. Revisar termos, política de privacidade, retenção e FAQ antes de anunciar a cobertura. Conferir manualmente os portais mesmo quando a lista vier vazia.

## Agendamento opcional em homologação

Executar como administrador do banco após conferir os dois segredos. O job chama uma vez por minuto e faz no máximo uma reserva por execução. O limite teórico de 60 consultas de processos por hora é global e cai com retentativas e pausas. Manter o piloto bem abaixo disso. Não prometer entrega imediata. A chamada pode consumir cota de funções.

```sql
select cron.schedule('neka-djen-pilot','* * * * *', $job$
  select net.http_post(
    url := 'https://' || ref.decrypted_secret || '.supabase.co/functions/v1/sync-djen',
    headers := jsonb_build_object('Content-Type','application/json','x-neka-djen',tok.decrypted_secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 44000
  )
  from vault.decrypted_secrets ref cross join vault.decrypted_secrets tok
  where ref.name='neka_djen_project_ref' and ref.decrypted_secret ~ '^[a-z0-9]{20}$'
    and tok.name='neka_djen_worker_token' and length(tok.decrypted_secret)>=32;
$job$);
```

## Supervisão e pausa

A primeira janela começa 13 dias antes da adesão. Depois, o serviço revisita os sete últimos dias consultados, com janela total de até 14 dias por execução para recuperar atrasos. Uma busca bem-sucedida agenda o próximo ciclo para dali a uma hora ou um minuto se houver atraso de datas. A interface atualiza a cada dois minutos enquanto aberta. Uma indisponibilidade mantém o último intervalo concluído. O status de atraso aparece após duas horas. Cancelamentos só aparecem se retornarem explicitamente na janela consultada. A ausência de um item não apaga o registro anterior.

Verificar invocações e códigos HTTP da função, além do cron. O sucesso do cron indica enfileiramento HTTP. Acompanhar diariamente as falhas e atrasos com a consulta agregada abaixo, considerando pausas por assinatura. A função limita cada busca a cinco páginas de 100 itens. Resposta parcial, falha ou mudança de contrato exige conferência manual. O projeto não armazena texto integral, nomes de destinatários ou credenciais judiciais neste módulo. Só segue endereços oficiais para consulta pública e certidão, aberta de forma manual.

```sql
select count(*) filter(where failed) as falhas,
       count(*) filter(where coalesce(checked_at,created_at)<now()-interval '2 hours') as atrasados
from public.djen_watches where enabled;
```

Para suspender a rotina, executar `select cron.unschedule('neka-djen-pilot');`, desativar a função e revogar o segredo dedicado. Reverter o frontend se necessário. Preservar os dados para análise e comunicar os escritórios sobre qualquer lacuna de cobertura.

## Referências

- [Resolução CNJ 455/2022 consolidada, especialmente artigos 11 a 13 e 18 a 20](https://atos.cnj.jus.br/atos/detalhar/4509)
- [Contrato público do DJEN no ambiente de homologação do CNJ](https://hcomunicaapi.cnj.jus.br/swagger/index.html)
- [Agendamento de funções no Supabase](https://supabase.com/docs/guides/functions/schedule-functions)
