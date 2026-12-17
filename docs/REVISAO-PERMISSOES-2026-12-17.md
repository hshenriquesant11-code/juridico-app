# Acesso a funções da NEKA

Revisão de 17 de dezembro de 2026. O escopo cobre as 22 assinaturas públicas com privilégios do proprietário da função que estavam disponíveis para o papel autenticado. A análise comparou as definições e os privilégios em homologação e produção. O teste de inventário roda em banco descartável com `npm run test:db`. Ele confere a lista de assinaturas, a ausência de execução anônima e o caminho de busca vazio. A análise do conteúdo das funções continua necessária quando as regras de negócio mudarem.

| Funções | Regra revisada |
| --- | --- |
| `create_organization` | A nova migração exige a segunda etapa quando cadastrada. Só a conta da sessão pode assumir a propriedade do novo escritório. |
| `list_organization_members`, `list_organization_invitations` | Diretório limitado aos membros do escritório. A lista de convites exige gestão. O diretório inclui e-mails da equipe. |
| `create_organization_invitation`, `revoke_organization_invitation`, `accept_organization_invitation` | Exigem o nível de autenticação da conta. Criação e revogação verificam a função do gestor. Aceite vinculado ao e-mail confirmado, ao convite e às regras de vagas. |
| `remove_organization_member`, `update_organization_member_role` | Regras de hierarquia, de vínculo e de segunda etapa. Preservam a propriedade. |
| `office_sections` | Alterar permissões de colaboradores e advogados exige proprietário e acesso vigente. |
| `office_trial`, `has_active_organization_subscription` | Exigem vínculo. O início do teste verifica titularidade, e-mail confirmado e elegibilidade. |
| `client_identity`, `save_client_profile` | Dados vinculados ao escritório. Identificação pessoal exige a permissão adicional de identidade. |
| `publish_case_document_upload`, `finalize_case_document_deletion` | Conferência da seção, do responsável, do estado do arquivo e do objeto armazenado. Exclusão de documento disponível reservada à gestão. O acesso de saída a documentos segue a regra própria do produto. |
| `record_court_alert`, `register_case_check`, `schedule_djen_task` | Conferem escritório, acesso vigente, função e seções envolvidas, inclusive tarefas quando aplicável. |
| `reserve_judicial_search` | Reserva por usuário, sujeita à seção de intimações, acesso vigente e intervalo mínimo. |
| `start_wa_pair`, `wa_suffix`, `disconnect_wa` | Operações limitadas à conta e ao escritório da sessão com acesso vigente. Iniciar vínculo exige intimações. Consulta do sufixo e desconexão são operações pessoais. |

O aviso do [Supabase](https://supabase.com/docs/guides/observability/advisors?lint=0029_authenticated_security_definer_function_executable) continua visível enquanto essas operações forem executáveis por contas autenticadas. A revisão não suprimiu avisos. Testes de permissões e casos de uso específicos complementam a revisão de código. Não há garantia de cobertura de todos os fluxos de usuário.

## Senhas novas

Cadastro e recuperação usam no mínimo 15 caracteres, com maiúscula, minúscula, número e símbolo. O login continua a aceitar as credenciais existentes. O arquivo de configuração local não altera automaticamente o Auth hospedado. Conferir em cada projeto as configurações do provedor de e-mail e manter a validação no servidor. A verificação de senhas vazadas é um recurso separado.

## Manutenção

Ao alterar uma função privilegiada, verificar a autorização no banco e acrescentar casos positivos e negativos ao teste. Revisar antes de incluir uma nova assinatura na lista. Conferir também a versão efetiva no ambiente de destino. Em caso de falha na autorização, manter a proteção e corrigir a função afetada com nova migração.
