# Avisos da NEKA

O administrador configura o acompanhamento, cada membro escolhe as preferências em Intimações → Meus avisos. Canais inicialmente desmarcados. Leitura e revisão continuam independentes. Nenhum aviso substitui o portal oficial. Não inclua cliente, número, tribunal, decisão ou peça em mensagens externas.

## E-mail

Use NEKA_RESEND_KEY exclusiva de envio e NEKA_RESEND_FROM com domínio verificado. Só a URL do projeto de produção ativa e-mail com esses segredos. Outros ambientes exigem NEKA_ALERT_DELIVERY_ENABLED=true. Para pausar todos os envios use NEKA_ALERT_DELIVERY_ENABLED=false e suspenda o job neka-personal-delivery. Os campos são segredos de Edge Functions, jamais variáveis VITE. A autenticação continua usando a configuração SMTP anterior.

Implante judicial-center e send-judicial-alert, incluindo _shared/delivery.ts, e aplique alert_delivery conforme o histórico do ambiente. A consulta POST autenticada do worker com x-neka-operation igual a status retorna nomes de canais. O caminho normal usa POST com x-neka-djen vindo do Vault. Não há operação de envio livre. O job em avisos-entrega.sql consome no máximo cinco itens por execução. Confirme a capacidade do provedor e monitore o volume antes de ampliar o piloto. Uma reserva sem conclusão em dez minutos vira uncertain. Investigue no provedor antes de reenviar. Accepted indica que o provedor aceitou o pedido. Não comprova leitura nem entrega ao destinatário. Itens pendentes expiram em 24 horas.

## WhatsApp Business

Preserve o aplicativo no telefone. Use cadastro oficial de coexistência com parceiro habilitado que permita Cloud API da Meta, token próprio e webhook com assinatura original. Não use fluxo de migração, exclusão da conta ou automação por QR do WhatsApp Web. Não solicite sincronização de histórico ou contatos. Confirme a elegibilidade, acesso aos ativos, tratamento de dados e custos antes de contratar qualquer provedor.

1. Crie o modelo de utilidade neka_aviso em pt_BR, sem parâmetros. Sugestão de texto para aprovação da Meta — “Há uma atualização nos avisos que você ativou na NEKA. Entre na sua conta e abra Intimações para conferir. Para interromper os avisos por WhatsApp, responda SAIR.”
2. Configure NEKA_WA_APP_SECRET, NEKA_WA_VERIFY_TOKEN aleatório de ao menos 32 caracteres, NEKA_WA_PHONE_ID e NEKA_WA_NUMBER com o número completo em dígitos incluindo 55. O ID do remetente é distinto do número. Configure NEKA_WA_TOKEN para envio, NEKA_WA_VERSION como versão Graph suportada pelo app e NEKA_WA_TEMPLATE igual a neka_aviso.
3. Cadastre https://PROJECT_REF.supabase.co/functions/v1/wa-confirm no aplicativo Meta com o mesmo token de verificação. Assine o campo messages da conta correta. A função valida o desafio GET e a assinatura HMAC do POST. Só trata a confirmação de vínculo e os comandos de saída. Não persiste mensagens nem conversa pessoal. Não envie histórico.
4. Defina NEKA_WA_ENABLED=true apenas com cadastro concluído, modelo aprovado e webhook funcional. Valide em homologação com conta controlada e autorização específica. Números independentes por ambiente. Ao ativar em produção, valide novamente remetente e cobrança. Cada advogado digita seu celular, confirma no próprio WhatsApp a mensagem gerada em até dez minutos, marca a opção e salva. Vincular não autoriza envio. Responder SAIR desvincula o celular e cancela avisos daquele número em todos os escritórios. Para um só escritório, desmarque e salve. O celular não é usado para autenticação.
5. Para pausar só o WhatsApp, desligue NEKA_WA_ENABLED mantendo o callback ativo para processar cancelamentos. Revise pendências antes de reabilitar.
