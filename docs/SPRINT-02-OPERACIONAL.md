# NEKA 0.5.0 — Sprint 02: Núcleo operacional

## Entrega

Esta versão adiciona uma camada operacional real para os cadastros de leads, clientes, casos e tarefas, usando o projeto Supabase já integrado ao fluxo de autenticação.

- Organização multiempresa mantida em `organizations` e `organization_members`.
- Tabelas operacionais com `organization_id` obrigatório.
- RLS para leitura, criação e atualização por membros da organização.
- Exclusão reservada a `owner` e `admin`.
- Chaves estrangeiras compostas impedem vínculos entre registros de organizações diferentes.
- Conversão de lead para cliente executada em uma função transacional e idempotente.
- Indicadores do dashboard calculados a partir dos registros do escritório.
- Trilha de auditoria mínima, sem copiar nomes, contatos, observações ou conteúdo dos registros.

## Limites explícitos

Esta entrega NÃO habilita:

- coleta de CPF, NIT/PIS, senha gov.br ou dados bancários;
- cadastro de laudos, exames, informações de saúde ou histórico médico;
- upload ou armazenamento de documentos;
- monitoramento de processos, leitura de intimações ou cálculo de prazos;
- geração de petições, pesquisa jurisprudencial ou aconselhamento jurídico por IA;
- bloqueio comercial por assinatura ou cobrança Asaas em produção.

A data de uma tarefa é um lembrete administrativo. Não representa cálculo ou validação de prazo jurídico.

## Dependências do banco

A migration operacional `20261125150000_operational_core.sql` depende destas estruturas já existentes:

1. `20261122180210_foundation_multi_tenant.sql` — organizações, papéis e funções de segurança.
2. `20261123190000_practice_areas_and_billing_foundation.sql` — catálogo de áreas jurídicas usado pelos casos.

A migration `20261123190001_asaas_billing_hardening.sql` é uma fundação adicional de cobrança; não é chamada pelo CRUD operacional e não ativa checkout ou pagamento. Como o CLI aplica todas as migrations locais pendentes, ela também aparecerá no dry-run e será aplicada em sequência se o push for confirmado.

## Processo de validação recomendado

1. Preservar o projeto Supabase atual: não é necessário criar outro projeto nem refazer Google OAuth, e-mail, contas ou organizações.
2. Atualizar o código local preservando `.env.local` e conferir as versões das migrations com `npx supabase migration list --remote`.
3. Confirmar backup disponível no painel antes de alterar o banco.
4. Executar `npx supabase db push --remote --dry-run`. O alvo deve ser `hseympfpcqcygdygiafj` e o dry-run deve listar somente `20261123190000`, `20261123190001` e `20261125150000`. Se listar outra migration, parar.
5. Após revisão e confirmação, aplicar com `npx supabase db push --remote` e verificar novamente `npx supabase migration list --remote`.
6. Testar cadastro/login, onboarding, CRUD, conversão de lead, filtros e dashboard usando registros sintéticos.
7. Criar uma segunda conta e uma segunda organização. Validar que uma conta não consegue ler, editar ou excluir registros da outra organização.
8. Verificar logs de Auth e Database e corrigir falhas. A homologação deve terminar antes de convidar escritórios ou inserir dados reais.

## Checklist de testes manuais

- [ ] Usuário A cria a organização A.
- [ ] Usuário B cria a organização B.
- [ ] A cria um lead, converte em cliente e confere se a conversão não duplica cliente ao repetir a ação.
- [ ] A cria um caso associado a um cliente da organização A.
- [ ] A cria tarefa associada a um cliente/caso da organização A.
- [ ] Alterações persistem após sair e entrar novamente.
- [ ] B não enxerga os registros de A.
- [ ] B não consegue usar um `organization_id` de A para inserir, atualizar ou excluir registros.
- [ ] Um usuário `collaborator` não consegue excluir registros.
- [ ] Um `owner` consegue excluir um lead sem vínculos.
- [ ] O dashboard mostra somente dados da organização selecionada.
- [ ] Nenhum dado pessoal sensível ou documento real é usado no piloto.

## Observação de arquitetura

O cliente da interface usa apenas a Publishable Key do Supabase. Nenhuma chave `service_role`, segredo Asaas ou segredo OAuth deve aparecer em variáveis `VITE_`, no código do navegador ou no repositório.
