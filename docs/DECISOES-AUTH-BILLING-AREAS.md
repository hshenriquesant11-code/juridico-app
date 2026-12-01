# NEKA — autenticação, cobrança e áreas jurídicas

## Objetivo desta atualização

Preparar a arquitetura para testar a NEKA com advogados de diferentes especialidades desde o piloto, sem criar um produto separado para cada ramo do Direito. A área jurídica deve ser um atributo configurável do escritório e, futuramente, de cada caso.

## Áreas jurídicas iniciais

O catálogo inicial inclui:

- Previdenciário
- Trabalhista
- Cível
- Família e Sucessões
- Consumidor
- Empresarial
- Tributário
- Criminal
- Imobiliário
- Administrativo
- Outras áreas

O escritório poderá habilitar uma ou várias áreas. A estrutura não deve presumir que um advogado ou escritório atua em apenas uma especialidade. Os fluxos específicos (por exemplo, cálculos previdenciários) serão módulos especializados e opcionais, enquanto clientes, documentos, tarefas, prazos, agenda, permissões e faturamento serão capacidades compartilhadas.

A migration `20261123190000_practice_areas_and_billing_foundation.sql` cria o catálogo e a relação de áreas habilitadas por organização. Ainda não existe uma tabela operacional de casos nesta versão; quando ela for criada, cada caso deverá referenciar a área aplicável e manter `organization_id` para isolamento multi-tenant.

## Pagamento obrigatório

A regra de produto definida é: o usuário pode acessar páginas públicas de apresentação, entrar/criar conta e consultar a cobrança; o workspace e os dados jurídicos só ficam disponíveis quando a organização possui assinatura ativa e período pago vigente.

A autorização não pode depender apenas de esconder telas no React. Deve ser aplicada no servidor e no PostgreSQL, por RLS em todas as tabelas operacionais. O frontend pode mostrar a tela de bloqueio, mas não decide se o pagamento foi recebido.

A migration cria `billing_subscriptions` e `private.organization_has_paid_access(organization_id)`. A tabela pode ser lida por membros da organização, mas gravação é reservada ao `service_role` do backend. O status deve ser atualizado por webhook autenticado do provedor após validação do evento e, quando necessário, consulta à API do provedor. Não aceitar `active`, valor, preço ou data de renovação enviados pelo navegador.

Estados previstos: `pending`, `active`, `past_due`, `canceled`, `expired` e `suspended`. A política estrita atual libera acesso apenas em `active` e enquanto `current_period_end` estiver definido e no futuro. Sem uma data de cobertura conhecida, o acesso é negado (fail closed). Não há período grátis automático. Antes de produção, decidir se haverá carência para falhas de cobrança e como tratar cancelamento ao fim do ciclo.

## Provedor de pagamento definido: Asaas

O provedor escolhido é o Asaas, com recorrência mensal (`MONTHLY`) e anual (`YEARLY`). A fundação inicial de backend está em `supabase/functions/create-asaas-subscription` e `supabase/functions/asaas-webhook`. A integração ainda depende de conta Sandbox, credenciais, definição de preços, tela de planos/cobrança e homologação ponta a ponta.

Documentação oficial:

- Visão geral: https://docs.asaas.com/docs/visao-geral
- Assinaturas: https://docs.asaas.com/reference/subscription-1
- Criar assinatura: https://docs.asaas.com/docs/creating-a-subscription
- Assinatura com cartão: https://docs.asaas.com/docs/criando-assinatura-com-cartao-de-credito

Não colocar token Asaas no frontend, no Git ou em `.env` versionado. Segredos devem existir apenas em secrets do ambiente backend/Edge Functions. Usar Sandbox antes de produção. O webhook precisa validar o token/segredo configurado, deduplicar eventos, registrar o ID do evento, confirmar o estado junto à API quando necessário e ser idempotente.

## Google e Apple — estado real do código

O código atual possui `OAuthProvider = "google" | "apple"` e `AuthProvider.signInWithOAuth(provider)` chama `supabase.auth.signInWithOAuth` para ambos. Portanto, a camada de serviço já aceita os dois provedores.

Isso não comprova que o login social esteja operacional. Para funcionar, ainda é necessário:

1. Criar/configurar as credenciais OAuth do Google e habilitar Google em Supabase Auth.
2. Configurar Apple Developer (App ID, Services ID, Team ID, Key ID e chave privada) e habilitar Apple em Supabase Auth.
3. Cadastrar no Supabase a URL de callback do próprio Supabase no painel de cada provedor.
4. Cadastrar em Supabase Auth → URL Configuration as URLs de retorno do site (local, staging e produção), incluindo `/auth/callback`.
5. As telas de login e a rota `/auth/callback` foram implementadas na sprint AUTH-01. Os botões Google/Apple ficam ocultos por padrão e só aparecem com as flags explícitas depois da configuração dos provedores.
6. Testar login social, logout, sessão persistente, erro de consentimento e retorno em domínio real antes de habilitar as flags.

Documentação oficial:

- Supabase Auth: https://supabase.com/docs/guides/auth
- Google OAuth: https://supabase.com/docs/guides/auth/social-sign-in/auth-google
- Google OAuth: https://supabase.com/docs/guides/auth/social-login/auth-google
- Apple OAuth: https://supabase.com/docs/guides/auth/social-login/auth-apple
- Redirect URLs: https://supabase.com/docs/guides/auth/redirect-urls

## Critérios antes de liberar o primeiro escritório

- Login e recuperação de acesso testados em domínio HTTPS.
- Workspace e onboarding com associação a uma organização.
- Todas as tabelas de dados jurídicos com `organization_id`, grants mínimos e RLS.
- Teste automatizado com dois escritórios: nenhum usuário acessa dados do outro.
- Checkout de Sandbox, webhook idempotente e sincronização de estados de pagamento.
- Workspace bloqueado quando não houver assinatura ativa; páginas de cobrança e suporte continuam acessíveis.
- Testes de downgrade, pagamento recusado, cancelamento, reembolso, webhook repetido e indisponibilidade do provedor.
- Termos, política de privacidade, retenção e atendimento definidos antes de receber dados reais.

## Limites desta entrega

As migrations preparam catálogo, áreas por organização, estado de assinatura, mapeamento privado de clientes Asaas, registro de eventos e função central de entitlement. As Edge Functions iniciam assinatura e recebem webhooks, mas ainda faltam UI de planos/cobrança, consulta/recuperação de primeira fatura, cancelamento, reconciliação e aplicação da regra paga nas futuras tabelas operacionais. Não executar em produção antes de revisar e testar em desenvolvimento/staging.
