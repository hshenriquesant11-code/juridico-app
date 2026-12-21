# NEKA — Plataforma de tecnologia jurídica

A **NEKA** é uma plataforma SaaS jurídica em construção, voltada a advogados autônomos e pequenos escritórios de diferentes áreas do Direito. O piloto começa com Previdenciário e inclui testes com outras especialidades, mantendo uma base comum de gestão. A visão de produto é reunir organização de contatos e clientes, gestão de casos, tarefas, documentos e, em etapas posteriores, automações e recursos de inteligência artificial com supervisão profissional.

> **Estado desta entrega: versão operacional em homologação (0.5.0).** Esta é uma atualização incremental do projeto existente. Ela preserva o Supabase já configurado para autenticação por e-mail e Google. A migration operacional ainda precisa passar por revisão de destino, backup e aplicação controlada; não use dados jurídicos reais nem convide escritórios externos antes dos testes de RLS com organizações isoladas e da revisão de privacidade.

## O que já está implementado

- Interface responsiva com identidade visual NEKA, navegação por rotas e menu para telas menores.
- Camada de dados para leads, clientes, casos e tarefas com consultas, criação, alterações de status/etapa, exclusão autorizada e atualização do dashboard.
- Políticas RLS por organização, chaves estrangeiras compostas para evitar vínculos entre organizações diferentes e auditoria mínima.
- Conversão de lead em cliente por RPC transacional e idempotente.
- Filtros das listagens consultam os dados do escritório atual; o dashboard usa contagens reais.
- Autenticação por e-mail/senha com telas de login e cadastro, confirmação de e-mail, recuperação e redefinição de senha.
- Callback de autenticação que utiliza o processamento de URL do Supabase SDK, sem troca manual duplicada de tokens.
- Rotas privadas com bloqueio fail-closed, preservação da rota pretendida e onboarding de escritório pela RPC `public.create_organization(text)`.
- Carregamento do perfil, nome do escritório e opção de sair a partir da sessão autenticada.
- Botões OAuth Google/Apple ocultos por padrão; só aparecem quando habilitados explicitamente após configuração e teste dos provedores.
- Migrações iniciais do Supabase para perfis, organizações, vínculos de membros, catálogo de áreas jurídicas e fundação de cobrança/assinaturas.
- Edge Functions iniciais para criação autenticada de assinatura Asaas mensal/anual e recebimento de webhooks autenticados, ainda dependentes de secrets, preços e homologação no Sandbox.
- PWA básico, cabeçalhos HTTP de segurança para Netlify/Cloudflare Pages, regras de SPA e configuração inicial do Capacitor.
- Testes automatizados para componentes, rotas, validação, cliente Supabase e contexto de autenticação.

## O que ainda falta para uma operação real

1. Conferir as migrations pendentes no projeto Supabase existente. A migration operacional depende de `20261123190000_practice_areas_and_billing_foundation.sql`; `20261123190001_asaas_billing_hardening.sql` prepara tabelas privadas de cobrança, sem ativar checkout. Antes de qualquer push, confirmar backup e revisar `npx supabase db push --remote --dry-run`.
2. Implementar edição completa dos dados principais e testar exclusões/relacionamentos com papéis diferentes.
3. Testar RLS com duas contas e duas organizações independentes antes de permitir qualquer uso com clientes reais.
4. Completar consentimento legal versionado e auditável no servidor. O marcador `terms_accepted_at` atual fica nos metadados editáveis do usuário e não substitui uma trilha imutável.
5. Fazer revisão de segurança e privacidade/LGPD, MFA, monitoramento, backups/restauração e retenção.
6. Implementar Storage privado, validação de uploads e controle de acesso a documentos.
7. Finalizar Asaas no Sandbox, tela de planos/cobrança, cancelamento, reconciliação e aplicação de entitlement nas tabelas operacionais.
8. Integrações jurídicas e recursos de IA permanecem futuros; nenhum recurso de IA está ativo.

A autenticação, onboarding e o núcleo operacional usam o projeto Supabase já configurado. Na última conferência, a migration de fundação multiempresa estava aplicada e as migrations `20261123190000` e `20261123190001` permaneciam pendentes; a migration operacional `20261125150000` é adicionada nesta versão. O `db push --remote` aplica todas as migrations locais pendentes: confira o alvo e o dry-run e faça backup antes de confirmar. A fundação Asaas não é um checkout comercial pronto; paywall e billing só podem ser ativados depois de UI, webhook, preços, reconciliação e políticas testadas.

## Requisitos

- Node.js `>=22.22.2` (recomendado Node 26 LTS ou versão compatível atual).
- npm `>=10`.

## Rodar localmente (Windows / PowerShell)

```powershell
Set-Location (Join-Path $HOME 'juridico-app')
npm ci
npm run dev
```

Abra a URL `Local` exibida pelo Vite (normalmente `http://localhost:5173`). Para testar no celular conectado à mesma rede Wi-Fi:

```powershell
npm run dev -- --host
```

## Verificações antes de publicar

```powershell
npm run lint
npm run format:check
npm run test
npm run build
```

O resultado de produção é criado em `dist/`.

## Variáveis do Supabase

Mantenha o `.env.local` já configurado para o projeto Supabase existente. Não substitua a URL, a Publishable Key nem `VITE_ENABLE_GOOGLE_OAUTH=true` durante esta atualização. Para novas máquinas, use `.env.example` como referência e preencha com as credenciais públicas do projeto escolhido:

```env
VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=SUA_CHAVE_PUBLICA
VITE_ENABLE_GOOGLE_OAUTH=false
VITE_ENABLE_APPLE_OAUTH=false
VITE_TERMS_URL=
VITE_PRIVACY_URL=
```

Nunca coloque `service_role`, senha do banco, segredo OAuth, token de webhook Asaas, API key Asaas, chave privada ou credencial de KMS em variáveis `VITE_*` ou em qualquer código enviado ao navegador. Os secrets Asaas são configurados apenas no runtime das Supabase Edge Functions, conforme `docs/ASAAS-SETUP.md`. `.env.local` é local e não faz parte desta entrega.

Consulte `docs/AUTH-01-CONFIGURACAO-SUPABASE.md` para URLs de retorno, confirmação de e-mail e provedores OAuth. Consulte `docs/SPRINT-02-OPERACIONAL.md` para a sequência de atualização incremental no projeto existente. Publique documentos legais e configure `VITE_TERMS_URL` e `VITE_PRIVACY_URL` antes de abrir o cadastro ao público.

## Publicar a prévia na web

A opção mais simples para a prévia demonstrativa é gerar a pasta `dist/` e publicá-la em uma hospedagem estática, como Netlify ou Cloudflare Pages. O repositório contém `_redirects` para o roteamento SPA e `_headers` com uma política inicial de segurança.

Configuração de build na hospedagem conectada ao GitHub:

- Build command: `npm ci && npm run build`
- Publish directory: `dist`
- Environment variables: configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` para habilitar login, cadastro e onboarding. Use somente as credenciais públicas do projeto correto.

Faça primeiro um deploy de **preview/staging**. Ao configurar o backend, ajuste `NEKA_ALLOWED_ORIGINS` nas Edge Functions e restrinja `connect-src` em `public/_headers` ao domínio exato do seu projeto Supabase. Teste as rotas diretamente, recarregue cada rota e verifique a política CSP no navegador. Não anuncie a prévia como sistema pronto para armazenar dados jurídicos.

## Estrutura principal

- `src/app/`: aplicação, rotas, navegação e provedores.
- `src/components/`: shell, componentes de interface e elementos reutilizáveis.
- `src/features/dashboard/`: painel com contagens do escritório e calendário.
- `src/features/leads/`: formulário conectado e validação de lead.
- `src/features/auth/`: login, cadastro, recuperação/redefinição e callback.
- `src/features/onboarding/`: criação inicial do escritório.
- `src/features/workspace/`: listagens e operações de leads, clientes, casos e tarefas.
- `src/repositories/operationalRepository.ts`: camada de acesso ao Supabase por organização.
- `src/lib/supabase/`: inicialização opcional do SDK com chave pública.
- `supabase/migrations/`: fundação multiempresa, catálogo/cobrança e núcleo operacional com RLS.
- `docs/`: arquitetura e instruções de execução/publicação.

## Segurança e dados

- Use apenas dados sintéticos nesta etapa.
- Não colete CPF, dados de saúde, documentos pessoais ou conteúdo de processos reais.
- Não exponha chaves privilegiadas no frontend.
- Não habilite IA com dados jurídicos até definir fornecedor, contrato, finalidade, retenção, controles de acesso e revisão humana.
- A RLS deve ser testada no backend; testes de UI não comprovam isolamento entre organizações.

## Roadmap proposto

**MVP multiespecialidade:** terminar a homologação do núcleo operacional com isolamento de organizações, completar edição, auditoria e segurança, publicar o domínio e depois finalizar cobrança. Documentos privados, automações, integrações judiciais e IA ficam para ciclos posteriores.
