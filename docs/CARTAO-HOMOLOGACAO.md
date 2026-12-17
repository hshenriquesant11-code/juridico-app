# Cartão da NEKA no Asaas Sandbox

## Escopo em 17 de dezembro de 2026

A função exige correspondência entre projeto, provedor e origem do aplicativo. Somente os domínios oficiais de staging e produção oferecem o cartão. Os dados do cartão ficam na página do Asaas. Uma assinatura antiga com forma de pagamento livre mantém a opção de retomada. Novas compras anuais exigem a escolha explícita da forma de pagamento.

| Escolha na NEKA | Valor da contratação | Próximo período |
| --- | --- | --- |
| Cartão no plano Anual | R$ 997,00 em até 12 parcelas sem acréscimo | Compra manual após 12 meses |
| Cartão no plano Fundador | R$ 597,00 em até 12 parcelas sem acréscimo, sujeito a reserva | Compra manual do Anual por R$ 997,00 |
| Cartão no plano Mensal | R$ 59,90 no primeiro mês | Recorrência de R$ 115,00 por mês |

## Conferência do Anual

O teste começou com um escritório fictício sem cobertura ativa. A repetição do pedido retornou a mesma fatura. O Asaas Sandbox confirmou a compra com 11 parcelas de R$ 83,08 e uma de R$ 83,12. Os 12 eventos de criação e os 12 de confirmação foram processados. O escritório recebeu acesso por um ano sem assinatura recorrente no provedor. Nenhum dado real de cliente ou número de cartão deve entrar nos registros de teste.

## Como reproduzir as verificações internas

- Execute os testes de cartão e painel com `npm run test -- src/test/annualCard.test.ts src/test/subscriptionPanel.test.tsx`.
- Execute `supabase/tests/qa_annual_card.sql` em homologação. A transação faz rollback de todos os registros. Ela verifica as permissões, a reserva do Fundador, o bloqueio antes do pagamento, os eventos repetidos, a revisão e o fim do ano sem nova cobrança.
- Valide cada parcela pelo provedor. Confira titular, identificação do pedido, lote, valor total e estado das parcelas. Estornos parciais podem aparecer na lista de devoluções de uma cobrança ainda confirmada. A revisão restringe o acesso até a conferência. Mensagens antigas de pagamento não restauram um pedido suspenso.

## Resultado do teste do provedor em 17 de dezembro

- Anual. Os doze avisos de estorno integral foram processados, o escritório ficou suspenso e o controle de acesso negou a entrada.
- Fundador. O cartão de recusa não liberou o acesso. A mesma fatura foi paga em 12 parcelas de R$ 49,75 com o cartão fictício de aprovação. O provedor confirmou o total de R$ 597,00 e a NEKA ativou um único ano com a reserva preservada.
- Mensal. A primeira cobrança foi de R$ 59,90. O painel do provedor confirmou a próxima mensalidade de R$ 115,00. A simulação de disputa gerou PAYMENT_CHARGEBACK_DISPUTE e suspendeu o acesso da conta fictícia.
- No webhook ativo do Sandbox foram marcados os três eventos de chargeback, recusa de captura, solicitação e negativa de estorno. Manter o mesmo conjunto de eventos em produção. Verificar a configuração em cada ambiente separadamente.
- Para reservas vencidas do Fundador com cartão, conferir se o provedor ainda aceita pagamentos. Manter a vaga enquanto houver dúvida. A limpeza automática de assinaturas recorrentes não processa parcelamentos. Em caso de estorno parcial ou disputa a reativação do anual exige análise humana.
- Para reverter, retirar a opção do checkout antes de reverter a interface. Manter a conciliação da fila e as colunas de identificação de lotes até encerrar todos os pedidos. Não descartar histórico financeiro.

[Guia de testes do Asaas](https://docs.asaas.com/docs/testando-pagamento-com-cart%C3%A3o-de-cr%C3%A9dito) · [Estornos](https://docs.asaas.com/docs/estornos)
