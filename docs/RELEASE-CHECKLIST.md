# Checklist de lançamento da NEKA

## Staging

- [ ] Validar o commit candidato na branch `staging`. Conferir lint, formatação, testes, auditoria npm, build e tipos das três Edge Functions no CI.
- [ ] Conferir o deploy no [Cloudflare Pages](https://neka-staging.pages.dev/entrar). Validar entrada, cadastro, recuperação, links diretos, recarregamento, CSP e layout em desktop e celular.
- [ ] Conferir que as variáveis da build apontam ao Supabase de staging (`ypmyhdozqneuchtvhygm`) e que as Edge Functions usam Asaas Sandbox. Manter credenciais do Asaas, do worker e `service_role` somente no servidor.
- [ ] Testar cadastro com confirmação por e-mail, recuperação e redefinição de senha, login, onboarding, troca de escritório e logout com contas de teste.
- [ ] Usar duas organizações e dados fictícios para validar persistência e isolamento. Cobrir leads, clientes, casos de áreas diferentes, tarefas, convites, permissões por papel, upload, download e exclusão de documentos. Validar a leitura de documentos existentes após expirar a assinatura e a rejeição de novos uploads.
- [ ] Homologar checkout mensal e anual no Sandbox. Conferir retorno da primeira cobrança, pagamento confirmado, atraso, cancelamento, estorno, chargeback, reentrega de webhook e recuperação depois de uma resposta inconclusiva. Confirmar uma única assinatura por tentativa.
- [ ] Conferir a resposta HTTP do worker e os estados da fila após o checkout. Investigar eventos que atingiram o limite de tentativas antes de considerar a cobrança homologada.
- [ ] Atualizar a evidência de homologação com o commit, a data e os cenários executados.

## Produção

- [ ] Confirmar o domínio oficial, o projeto de hospedagem, o Supabase de produção e os ambientes no Asaas. Conferir URLs de confirmação e recuperação, lista de origens do checkout e configuração SMTP.
- [ ] Publicar Termos de Uso e Política de Privacidade, configurar as URLs da build e registrar o aceite versionado no servidor. Validar retenção, exclusão, atendimento a titulares e resposta a incidentes com os responsáveis.
- [ ] Revisar MFA, proteção contra senhas vazadas, permissões administrativas e trilha de auditoria. Conferir controle de acesso aos documentos, proteção em trânsito e em repouso, chaves e retenção conforme o escopo acordado.
- [ ] Confirmar rotina de backup e ensaiar a restauração do banco e dos objetos do Storage em ambiente isolado. Registrar a revisão e os passos de reversão do deploy.
- [ ] Após aprovação de staging, comparar o histórico de migrações da produção com o commit candidato. Rodar `npx supabase db push --remote=<ref-producao> --dry-run` e conferir todas as versões pendentes. Aplicar o esquema validado antes de publicar as funções que dependem dele.
- [ ] Validar a geração do build de produção e o domínio com HTTPS. Conferir que somente chaves públicas entram em `VITE_*` e que o frontend usa o Supabase de produção.
- [ ] Configurar alertas para falhas de autenticação, erros de aplicação, worker inativo e eventos Asaas que esgotaram as tentativas. Conferir a identificação e o tratamento operacional de divergências entre a NEKA e o Asaas.
- [ ] Validar o fluxo de gestão da assinatura, inclusive cancelamento e regularização. Se o piloto operar com atendimento manual, documentar o canal, os responsáveis e como verificar o resultado nos dois sistemas.
- [ ] Liberar o piloto com dados reais após a aprovação dos controles técnicos, operacionais e de privacidade.
