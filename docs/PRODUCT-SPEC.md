# Especificação de produto — NEKA

## 1. Identidade e posicionamento

- **Marca de produto:** NEKA (wordmark visual `neka.`).
- **Categoria:** LegalTech / SaaS jurídico.
- **Mercado inicial:** Brasil.
- **Mercado de entrada:** advogados autônomos e pequenos escritórios de diferentes áreas jurídicas.
- **Primeiro módulo especializado:** Direito Previdenciário.
- **Piloto:** Previdenciário e outras especialidades selecionadas junto aos primeiros advogados de teste.
- **Visão:** construir uma plataforma jurídica multiespecialidade com módulos comuns de operação e fluxos especializados por área.
- **Princípios de experiência:** interface limpa, navegação simples, linguagem direta, redução de tarefas operacionais e informações claras sobre o que está pendente.

A marca NEKA foi escolhida pelo fundador como nome de produto. A disponibilidade jurídica da marca, domínio e perfis sociais ainda deve ser verificada antes do uso comercial.

## 2. Problema que o produto pretende resolver

Profissionais jurídicos podem depender de ferramentas fragmentadas para acompanhar contatos, clientes, processos, prazos, documentos e rotinas administrativas. A NEKA pretende reunir esses fluxos em uma experiência integrada. A base comum será multiespecialidade desde o piloto, enquanto automações e modelos específicos serão desenvolvidos por ramo do Direito.

## 3. Módulos e escopo desejado

### Operação principal

- Gestão de leads e triagem inicial.
- Cadastro e histórico de clientes.
- Gestão de casos/processos e seus status.
- Gestão de tarefas, prazos, responsáveis e agenda.
- Organização de documentos por cliente e caso.
- Painel com indicadores operacionais e atividades recentes.
- Gestão de escritório, equipe, papéis e permissões.

### Evolução do produto

- Automação de documentos e rotinas administrativas.
- Catálogo de áreas jurídicas e configuração de uma ou várias áreas por escritório.
- Associação de cada caso à área jurídica pertinente (a tabela operacional de casos ainda precisa ser criada).
- Modelos e fluxos especializados em benefícios previdenciários e, gradualmente, em outras áreas priorizadas pelos clientes-piloto.
- Integrações com serviços e ferramentas usados pelos escritórios, após avaliação técnica e jurídica.
- Assistência por inteligência artificial para leitura, organização e preparação de informações, sempre com revisão e aprovação do profissional.
- Evolução gradual dos módulos especializados conforme a validação com advogados de diferentes áreas.

## 4. Direção para inteligência artificial

A direção desejada é uma arquitetura híbrida: regras e validações estruturadas para operações previsíveis, com modelos de IA como apoio em tarefas que exigem interpretação de linguagem e documentos. A IA não deve tomar decisões jurídicas finais, protocolar atos ou enviar comunicações em nome do advogado sem autorização explícita e revisão humana.

Antes de qualquer integração com modelos externos, definir quais dados podem ser enviados, base legal, contratos, localização do processamento, retenção, controles de acesso, anonimização/minimização e registro das solicitações. A IA não está implementada nesta prévia.

## 5. Segurança, privacidade e governança

- Isolamento por organização/tenant no banco, com RLS e privilégios mínimos.
- Autenticação segura, confirmação de e-mail, recuperação de acesso e MFA.
- Nunca expor `service_role`, credenciais administrativas ou chaves privadas no frontend.
- Storage privado para documentos, autorização por organização e URLs assinadas de curta duração.
- Criptografia de aplicação e gestão/rotação de chaves para identificadores de alto risco, como CPF, antes de armazená-los.
- Auditoria de ações críticas, monitoramento, backups e testes de restauração.
- Política de retenção, direitos dos titulares, contratos com operadores e resposta a incidentes.
- Sem cache offline de dados jurídicos/documentos nos dispositivos nesta etapa.

Esses controles são objetivos de engenharia. A interface e a migration inicial não comprovam que todos estejam implantados ou revisados.

## 6. Arquitetura técnica escolhida

- Frontend: React, TypeScript e Vite.
- Interface e formulários: componentes React, React Hook Form e Zod.
- Cache/estado de servidor: TanStack Query.
- Backend inicial pretendido: Supabase Auth, PostgreSQL, Row Level Security e Storage.
- Aplicação móvel futura: Capacitor, reutilizando a experiência web após amadurecer a infraestrutura e o fluxo mobile.
- Desenvolvimento: assistência de ferramentas de IA, com revisão humana do código, testes e segurança.

A arquitetura atual contém o frontend de demonstração, autenticação e onboarding integrados ao Supabase, fundação de organizações/perfis/membros, catálogo de áreas e estrutura inicial Asaas (Edge Functions e estado de assinatura). Ainda não contém CRUD operacional, checkout/billing UI, Storage nem integração com IA.

## 7. Cobrança e acesso

- Provedor definido: Asaas.
- Periodicidade: mensal e anual.
- Preços: ainda não definidos; devem ser configurados no backend em centavos, nunca recebidos do navegador.
- A assinatura criada permanece `pending`; o workspace só pode ser liberado após evento de pagamento confirmado/recebido, com período de cobertura válido.
- O bloqueio deve estar nas políticas RLS de todas as tabelas operacionais, além do guard de interface.
- Sandbox é obrigatório antes da produção. Detalhes em `docs/ASAAS-SETUP.md`.

## 8. Referência competitiva

ADVBOX foi indicada pelo fundador como referência de mercado e objetivo de comparação. A NEKA deve aprender com categorias consolidadas de gestão jurídica, sem copiar interface ou identidade. A diferenciação pretendida será construída por uma experiência simples e integrada, capacidade multiespecialidade e evolução cuidadosa de automações/IA, com Previdenciário como primeiro módulo especializado.

## 9. Sequência recomendada de entrega

1. **Fundação segura:** validar em staging a autenticação e onboarding já implementados; completar perfis, papéis, MFA e RLS testada com duas organizações.
2. **MVP operacional:** leads, clientes, casos, tarefas e prazos com CRUD real e histórico.
3. **Documentos:** Storage privado, permissões, validação, auditoria e retenção.
4. **Produtividade:** modelos, automações e relatórios operacionais.
5. **IA responsável:** assistentes com limites, trilha de auditoria, avaliação de qualidade e aprovação humana.
6. **Escala:** integrações, expansão de áreas jurídicas e aplicativos móveis após estabilização da plataforma.

## 10. Critério para considerar o MVP pronto

O MVP não deve ser considerado pronto apenas por compilar ou apresentar telas. Deve permitir que usuários autenticados de escritórios diferentes executem os fluxos principais, sem acessar dados de outro tenant; deve persistir e validar os dados no servidor; deve registrar operações críticas; e deve passar por testes de RLS, fluxos E2E, revisão de segurança e privacidade antes de receber informações reais.
