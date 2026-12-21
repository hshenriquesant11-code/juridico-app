# Como executar e publicar a NEKA

> A autenticação e o onboarding de escritório usam Supabase Auth e a RPC existente. Os módulos de leads, clientes, casos e tarefas ainda são demonstrativos: não use dados jurídicos ou de clientes reais.

## 1. Atualizar a pasta do projeto

1. Faça uma cópia de segurança da pasta atual `$HOME\juridico-app`.
2. Extraia o pacote NEKA sobre a pasta existente. A entrega não inclui `.git`, `node_modules`, `dist`, `.env.local` nem metadados locais do Supabase; esses itens existentes não devem ser apagados.
3. Preserve seu `.env.local` atual. Ele é local e não é incluído no pacote.

## 2. Requisitos

- Node.js `>=22.22.2` (recomendado Node 26 LTS ou versão compatível atual).
- npm `>=10`.

Confira no PowerShell:

```powershell
node -v
npm -v
```

## 3. Executar no computador

```powershell
Set-Location (Join-Path $HOME 'juridico-app')
npm ci
npm run dev
```

Abra o endereço `Local` mostrado pelo Vite (normalmente `http://localhost:5173`). Para testar no celular pela mesma rede Wi-Fi:

```powershell
npm run dev -- --host
```

Abra no celular o endereço `Network` exibido no terminal. Permita a conexão apenas em rede privada se o firewall do Windows perguntar.

## 4. Validar antes de publicar

```powershell
npm run lint
npm run format:check
npm run test
npm run build
```

O comando de build gera `dist/`. Não publique se testes, lint ou build falharem.

## 5. Publicar uma prévia

1. Gere o build com `npm run build`.
2. Publique **somente a pasta `dist/`** em Netlify ou Cloudflare Pages.
3. Para deploy conectado ao GitHub, use `npm ci && npm run build` como build command e `dist` como diretório de publicação.
4. Configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` no ambiente de build, usando somente os valores públicos do projeto correto. Configure também as URLs de retorno no painel Supabase.
5. Faça primeiro um deploy de preview/staging.
6. Teste cadastro, confirmação de e-mail, login, recuperação e redefinição de senha, onboarding e logout. Teste também as rotas diretamente e recarregue a página.
7. Verifique o console do navegador e a política CSP. `public/_headers` está restrito ao domínio padrão do projeto Supabase atualmente vinculado; atualize o domínio exato se mudar de projeto.

O arquivo `public/_redirects` encaminha rotas da SPA para `index.html`; `public/_headers` contém cabeçalhos para hospedagens que suportam esse formato.

## 6. Supabase Auth e onboarding

1. No desenvolvimento local, copie `.env.example` para `.env.local` se ainda não existir. Preserve o arquivo local existente e preencha `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` com os valores públicos do projeto.
2. No painel Supabase, em Authentication → URL Configuration, inclua `http://localhost:5173/auth/callback` e `http://localhost:5173/redefinir-senha` na lista de Redirect URLs. Inclua também os endereços equivalentes do domínio de staging/produção.
3. Revise o provedor Email e a política de confirmação. Os fluxos do aplicativo tratam tanto cadastro com confirmação obrigatória quanto cadastro que retorna sessão imediatamente.
4. Google e Apple ficam desativados por padrão. Só habilite as flags `VITE_ENABLE_GOOGLE_OAUTH` ou `VITE_ENABLE_APPLE_OAUTH` depois de configurar e testar credenciais e callbacks no painel do Supabase e nos consoles dos provedores.
5. Publique Termos de Uso e Política de Privacidade e defina `VITE_TERMS_URL` e `VITE_PRIVACY_URL` antes de abrir o cadastro ao público.

O onboarding consulta o vínculo de organização do usuário autenticado e, quando não existe, chama `public.create_organization(text)`. O banco define `owner`; o frontend não escolhe o papel nem insere diretamente membros. O marcador `terms_accepted_at` fica nos metadados editáveis do usuário e não é prova imutável de consentimento. Implemente consentimento versionado e auditável no servidor/banco antes do lançamento público.

### Estado das migrações em produção

Na última verificação remota realizada em 24/11/2026, a migração `20261122180210` estava aplicada. As migrações `20261123190000` e `20261123190001` estavam pendentes. AUTH-01 não altera nem exige a aplicação dessas migrações. Não execute `supabase db push` sem revisar o SQL e a finalidade da próxima sprint.

Nunca coloque `service_role`, senha do banco, segredo OAuth, token de webhook Asaas, API key Asaas, chave privada ou credencial de KMS em variáveis `VITE_*` ou no código do navegador.

## 7. Limites funcionais atuais

O login, o cadastro, a recuperação/redefinição de senha, o callback e o onboarding estão implementados no frontend e integrados ao Supabase, mas ainda precisam de teste real no projeto e no domínio publicados. As telas de leads, clientes, casos, tarefas e dashboard continuam demonstrativas; seus registros e filtros não são persistidos. Não inserir dados reais.

Ainda faltam tabelas operacionais e CRUD completo com RLS, Storage privado, auditoria, backups testados, MFA, consentimento versionado, testes E2E e revisão independente de segurança/privacidade. A autenticação básica não torna esta versão pronta para operação jurídica.

## 8. Mobile

O PWA pode ser instalado pelo navegador compatível, mas não oferece modo offline nem sincronização. O Capacitor está configurado como base; Android/iOS ainda precisam ser gerados, configurados e testados. Antes de publicar em lojas, defina o `appId` oficial e configure assinatura, privacidade e política de dados. Compilação iOS exige macOS e Xcode.
