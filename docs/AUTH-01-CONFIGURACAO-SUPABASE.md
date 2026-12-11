# NEKA — Configuração da autenticação (AUTH-01)

Este documento descreve as configurações externas necessárias para testar a autenticação implementada no código.

## 1. Variáveis locais

No arquivo `.env.local` da máquina de desenvolvimento, mantenha somente variáveis públicas do frontend:

```env
VITE_SUPABASE_URL=https://SEU-PROJETO.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=SUA_CHAVE_PUBLICA
VITE_ENABLE_GOOGLE_OAUTH=false
VITE_ENABLE_APPLE_OAUTH=false
VITE_TERMS_URL=
VITE_PRIVACY_URL=
```

Não coloque `service_role`, senhas de banco, credenciais privadas do Google/Apple, chave de API do Asaas ou token de webhook em variáveis `VITE_*`.

## 2. URLs de redirecionamento

No painel Supabase, acesse Authentication → URL Configuration.

- Defina o Site URL para a origem local de desenvolvimento, normalmente `http://localhost:5173`.
- Adicione `http://localhost:5173/auth/callback` à lista de Redirect URLs.
- Adicione `http://localhost:5173/redefinir-senha` à lista de Redirect URLs.
- Para produção, adicione os mesmos caminhos usando o domínio HTTPS real do NEKA.
- Ao publicar, ajuste o Site URL para o domínio de produção.

Não utilize curingas amplos desnecessários na lista de redirecionamentos.

## 3. Confirmação de e-mail

Em Authentication → Providers → Email, revise a política de confirmação de e-mail. O cadastro foi implementado para tratar os dois cenários: confirmação obrigatória (sem sessão imediata) e cadastro que retorna uma sessão.

Revise também os templates de confirmação e recuperação de senha para garantir que os links retornem ao domínio correto do aplicativo.

## 4. Google e Apple

Os botões OAuth ficam ocultos por padrão. Só altere `VITE_ENABLE_GOOGLE_OAUTH` ou `VITE_ENABLE_APPLE_OAUTH` para `true` depois de:

1. Configurar as credenciais e URLs de callback do provedor no painel Supabase.
2. Configurar as URLs autorizadas no console do respectivo provedor.
3. Testar o fluxo completo em ambiente de desenvolvimento.

As credenciais privadas do provedor pertencem ao painel Supabase, não ao frontend.

## 5. Termos e privacidade

Publique e revise os documentos legais e preencha `VITE_TERMS_URL` e `VITE_PRIVACY_URL` antes de abrir o cadastro ao público. Enquanto essas URLs estiverem vazias, a interface informa que os documentos ainda precisam ser publicados.

O código registra `terms_accepted_at` nos metadados iniciais do usuário como um marcador preliminar. Metadados de usuário podem ser alterados pelo próprio usuário e **não constituem trilha de auditoria imutável**. Antes do lançamento comercial, implemente um registro de consentimento versionado e auditável no servidor/banco, com política de retenção adequada.

## 6. Organização do escritório

O onboarding utiliza exclusivamente a RPC `public.create_organization(text)`. O frontend não envia papel de acesso e não insere diretamente linhas em `organization_members`. A função existente define `owner` no banco.

A consulta de perfis, organizações e vínculos depende das políticas RLS e dos grants já existentes. Nenhuma migração é aplicada por esta sprint.

## 7. Revisão antes de produção

- Validar a confirmação de e-mail em domínio real.
- Validar recuperação e redefinição de senha em domínio real.
- Testar tentativas com sessão expirada e links inválidos.
- Confirmar HTTPS e fallback SPA no hosting.
- Publicar Termos de Uso e Política de Privacidade.
- Implementar consentimento versionado e auditável antes do lançamento público.
- Revisar políticas RLS com contas de dois escritórios diferentes.
