# Changelog

## 0.5.0 — Sprint 02: Núcleo operacional

- Added Supabase operational data layer for leads, clients, cases and tasks.
- Added organization-scoped RLS policies, composite foreign keys and minimal audit metadata.
- Added atomic lead-to-client conversion RPC.
- Replaced demonstration lists and dashboard metrics with organization data queries.
- Added CRUD-oriented forms, status updates and filters for operational modules.
- Added explicit product limits for sensitive identifiers, documents, legal deadlines and AI features.
- Added a development-only migration and validation checklist; production migrations were not applied.

## 0.4.1 — correções AUTH-01

- Mantém a confirmação de redefinição de senha visível após o Supabase encerrar o estado de recuperação.
- Corrige expectativas dos testes de login, callback e onboarding para validar a região real do dashboard.
- Ajusta testes da marca NEKA e da busca para aguardar o shell autenticado.
- Aumenta a tolerância do teste do módulo Leads carregado sob demanda.
- Nenhuma migração SQL ou alteração no banco remoto.

# Histórico de versões

## 0.4.0 — AUTH-01: autenticação e onboarding

- Criadas telas de login, cadastro, recuperação e redefinição de senha.
- Criada rota de callback para confirmação de e-mail e OAuth, delegando a leitura do retorno ao Supabase SDK.
- Protegidas as rotas privadas com redirecionamento ao login e preservação do destino.
- Adicionado onboarding do escritório pela RPC `public.create_organization(text)`, sem permitir ao navegador escolher o papel do membro.
- O perfil e o nome do escritório no shell passam a vir do Supabase; adicionada ação de sair.
- OAuth Google/Apple permanece oculto por padrão até a configuração dos provedores.
- Adicionados testes de interface para validação, recuperação, proteção de rotas e onboarding.
- Nenhuma migração SQL foi alterada ou aplicada nesta sprint.

## 0.3.0 — Asaas e piloto multiespecialidade

- Confirmada a cobrança recorrente Asaas com ciclos mensal e anual.
- Adicionadas Edge Functions para iniciar assinatura autenticada e receber webhooks Asaas.
- Adicionadas tabelas privadas para mapear clientes do provedor e deduplicar eventos.
- A checagem de acesso pago passou a exigir data de cobertura conhecida e vigente (fail closed).
- Catálogo de áreas jurídicas tratado como configuração do escritório; Previdenciário continua sendo o primeiro módulo especializado, com piloto aberto a outras áreas.
- Preços comerciais permanecem pendentes e são configurados exclusivamente no backend.

# Histórico desta entrega

## NEKA Preview 0.1.0

- Substituição da identidade provisória Clara pela marca `neka.` / NEKA no shell, metadados, favicon, ícones PWA, manifesto e configuração Capacitor.
- Atualização do dashboard com saudação conforme o horário local, tarefas marcáveis temporariamente e calendário dinâmico com navegação entre meses e seleção de data.
- Criação de telas demonstrativas para Leads, Clientes, Casos, Tarefas, Configurações e Central de ajuda.
- Adição de busca/filtros locais e aviso permanente de prévia: registros fictícios, alterações temporárias e proibição de inserir dados reais.
- Remoção de controles sem ação real na navegação do shell e implementação de busca rápida por módulo.
- Carregamento sob demanda das telas secundárias e do SDK Supabase quando o ambiente público estiver configurado.
- Ajuste da configuração local do Supabase: confirmação de e-mail habilitada, senha mínima de 12 caracteres, requisito de maiúsculas/minúsculas/números/símbolos, TOTP habilitado e seed inexistente desabilitado.
- Consolidação da visão e do roadmap em `PRODUCT-SPEC.md`, além de arquitetura, instruções de execução, checklist de release e CI no GitHub Actions.
- Novos testes para filtros e interações dos módulos demonstrativos.

### Limites mantidos

Esta entrega continua sendo uma prévia. Não inclui login visível, onboarding, CRUD conectado, tabelas operacionais, Storage, integrações, IA ou liberação para uso com dados jurídicos reais.
