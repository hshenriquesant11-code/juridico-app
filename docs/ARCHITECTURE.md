# Arquitetura — NEKA LegalTech

## Visão de produto

A NEKA é um SaaS jurídico brasileiro para advogados autônomos e pequenos escritórios de diferentes áreas. O piloto começa pelo Previdenciário e inclui outros ramos conforme os advogados de teste. Clientes, casos, tarefas, prazos, agenda, equipe e documentos serão capacidades compartilhadas; cálculos, modelos e automações especializadas serão módulos por área.

## Estado implementado nesta entrega

- Frontend React, TypeScript e Vite com navegação responsiva.
- Supabase Auth integrado por `AuthProvider`: login, cadastro, confirmação de e-mail, recuperação/redefinição de senha e callback.
- Rotas privadas com bloqueio fail-closed, redirecionamento para login e preservação do destino solicitado.
- Onboarding do escritório pela RPC `public.create_organization(text)`; o banco, não o navegador, define o papel `owner`.
- Perfil, nome do escritório e logout carregados a partir da sessão e das tabelas com RLS.
- OAuth Google/Apple oculto por padrão até configuração e teste dos provedores.
- Dashboard, leads, clientes, casos e tarefas ainda usam registros sintéticos e operações temporárias; não há CRUD operacional conectado.
- Migrations locais para catálogo de áreas jurídicas e fundação/hardening da cobrança Asaas; a aplicação remota depende de revisão e implantação em sprint própria.
- Edge Functions iniciais do Asaas: criação autenticada de assinatura mensal/anual e webhook com token dedicado, deduplicação e sincronização inicial de status. O fluxo ainda depende de secrets/preços, UI e homologação Sandbox.
- PWA sem service worker/cache offline e configuração Capacitor ainda provisória.

AUTH-01 não altera tabelas nem aplica migrações. A autenticação básica no frontend não equivale a uma revisão de segurança completa nem autoriza uso de dados jurídicos reais.

## Arquitetura alvo

`src/app` (rotas e provedores) → `src/features/*` (módulos e casos de uso) → `src/repositories` (acesso a dados) → `src/lib/supabase` (Auth, PostgreSQL e Storage).

As regras críticas precisam existir no servidor/banco, não apenas em formulários. Tipos e validações de frontend melhoram a experiência, mas não substituem constraints, políticas, permissões e validações no backend.

## Multi-tenancy

Toda entidade operacional deve possuir `organization_id`. Relações entre organização, cliente, caso, tarefa e documento devem usar chaves estrangeiras compatíveis para impedir vínculos cruzados. A autorização deve derivar da associação do usuário autenticado; nunca confiar em um `organization_id` enviado pelo navegador como prova de acesso.

As migrations atuais criam a base de organização/membros, catálogo de áreas e fundação de cobrança. Ainda faltam tabelas operacionais. Antes de CRUD, acrescentar `organization_id` e referências de área aos casos, grants explícitos, RLS por operação e a checagem de assinatura paga (`private.organization_has_paid_access`) em todas as tabelas operacionais. Testar duas organizações tentando ler, inserir, alterar e excluir dados umas das outras.

## Dados pessoais e documentos

Não persistir CPF, documentos, dados de saúde ou detalhes sensíveis de processos nesta fase. Antes de habilitar esses dados, definir classificação, finalidade, base legal, minimização, retenção, criptografia de aplicação para identificadores de alto risco, gestão e rotação de chaves, Storage privado, validação de uploads, antivírus, auditoria e backup/restauração testados.

A chave `service_role` nunca pode ir ao navegador. O frontend usa apenas URL e chave pública do Supabase. RLS e privilégios precisam negar por padrão. A existência de políticas na migration de fundação não equivale a uma revisão de segurança completa.

## Inteligência artificial

Nenhuma função de IA está conectada nesta prévia. Antes de habilitar IA, escolher fornecedores, revisar termos e localização de processamento, definir quais dados podem sair do ambiente, limitar retenção, aplicar controles por organização, registrar ações relevantes e exigir revisão humana antes de qualquer orientação, documento ou ato jurídico ser usado.

## PWA e mobile

O manifesto PWA está configurado, mas não há service worker nem cache offline deliberadamente. Capacitor está preparado; as pastas Android/iOS e as configurações de assinatura ainda precisam ser geradas/revisadas. O `appId` atual é provisório e deve ser substituído pelo identificador de domínio reverso definido pelo proprietário antes da publicação em lojas.

## Hospedagem

A saída estática é `dist/`. `public/_redirects` suporta rotas SPA e `public/_headers` define cabeçalhos iniciais de segurança. O `connect-src` está restrito ao projeto Supabase atualmente vinculado; se o projeto mudar, ajuste o domínio exato e valide CSP no navegador, HTTPS, HSTS e rotas profundas em hospedagem real.

## Ambientes

Manter development, staging e production separados. Credenciais, projetos, domínios e dados não devem ser compartilhados entre ambientes. A publicação desta versão deve ser tratada como preview demonstrativa, não como ambiente de produção para escritórios.

## Cobrança Asaas

As assinaturas são mensais ou anuais. O frontend nunca informa valores: `NEKA_MONTHLY_PRICE_CENTS` e `NEKA_ANNUAL_PRICE_CENTS` são secrets no ambiente de Edge Functions. A criação da assinatura exige usuário autenticado com papel owner/admin. Webhooks são autenticados pelo header `asaas-access-token`, deduplicados pelo ID do evento e usados para sincronizar estado. Criar assinatura não prova pagamento. Acesso pago exige status ativo e `current_period_end` conhecido e futuro. Consulte `docs/ASAAS-SETUP.md`.
