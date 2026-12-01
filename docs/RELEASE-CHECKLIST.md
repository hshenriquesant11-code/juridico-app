# Checklist de lançamento — NEKA

## Etapa A — validação técnica da atualização incremental

- [ ] Confirmar que o `.env.local` existente foi preservado e continua apontando ao projeto Supabase atual.
- [ ] Confirmar que `.env.local`, `supabase/.temp`, `.git` e `node_modules` não foram incluídos em pacotes públicos.
- [ ] Preservar `.env.local` apenas na máquina do desenvolvedor; não publicar arquivos `.env`.
- [ ] Rodar `npm ci`, `npm run lint`, `npm run test` e `npm run build`.
- [ ] Fazer deploy de preview em hospedagem estática HTTPS.
- [ ] Testar links diretos e recarregamento de todas as rotas.
- [ ] Testar layout em desktop, tablet e celular.
- [ ] Verificar console, rede, CSP e cabeçalhos HTTP.
- [ ] Confirmar que o repositório e o pacote público não contêm `.env.local`, `supabase/.temp`, `.git` ou `node_modules`.

## Etapa B — atualizar e homologar o núcleo operacional no projeto existente

- [ ] Confirmar backup e revisar o alvo de `npx supabase db push --remote --dry-run`.
- [ ] Aplicar apenas as migrations pendentes esperadas, após aprovação do dry-run.
- [ ] Criar duas contas de teste e duas organizações independentes.
- [ ] Testar isolamento RLS em leitura, inserção, atualização e exclusão.
- [ ] Testar persistência de lead, conversão para cliente, caso e tarefa após sair e entrar novamente.
- [ ] Completar edição de campos principais e regras de exclusão.
- [ ] Implementar funções e permissões por papel (owner, admin, lawyer, collaborator).
- [ ] Implementar MFA, auditoria de ações críticas e gerenciamento de sessão.
- [ ] Definir privacidade, retenção, contratos, base legal e resposta a incidentes.
- [ ] Fazer testes E2E, testes de RLS e revisão independente de segurança.

## Etapa C — preparar operação comercial

- [ ] Definir valores dos planos mensal e anual (a periodicidade e o provedor Asaas já foram escolhidos).
- [ ] Configurar secrets de Asaas somente nas Edge Functions e testar no Sandbox.
- [ ] Validar webhooks duplicados, pagamento confirmado, atraso, reembolso, chargeback e cancelamento.
- [ ] Implementar UI de planos/cobrança, retorno da primeira fatura, cancelamento e regularização.
- [ ] Aplicar verificação de assinatura paga nas RLS de todas as tabelas operacionais.
- [ ] Escolher domínio oficial e identidade de marca definitiva.
- [ ] Publicar Termos de Uso, Política de Privacidade e informações da controladora/operadora.
- [ ] Configurar observabilidade, backups, alertas e restauração testada.
- [ ] Validar acessibilidade e desempenho em dispositivos reais.
- [ ] Iniciar piloto controlado com dados reais somente após aprovação técnica, operacional e jurídica.

## Recursos que permanecem fora desta versão

O login, cadastro, recuperação de senha, callback e onboarding já existem no código e estão conectados ao Supabase, mas ainda precisam de teste real em staging/produção. Storage privado, UI de cobrança completa, cancelamento/reconciliação da assinatura, integração com sistemas jurídicos, cálculos previdenciários, consulta processual e inteligência artificial ativa ainda não estão disponíveis. A camada Asaas ainda precisa de secrets, preços e homologação Sandbox. Não apresentar esses recursos como disponíveis até serem implementados e testados.
