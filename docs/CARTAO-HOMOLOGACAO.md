# Cartão da NEKA no Asaas Sandbox

## Escopo em 17 de dezembro de 2026

A opção de cartão aparece em staging e nos testes automatizados. A função de contratação exige o ambiente Sandbox para o pedido explícito de cartão. Os dados do cartão ficam na página do Asaas. A opção “Escolher no Asaas” mantém o fluxo recorrente anterior.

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

## Antes de abrir a modalidade aos clientes

- No Sandbox, estorne a compra fictícia, confira as notificações de estorno e valide a suspensão somente no escritório de teste.
- Complete os cenários de recusa, Fundador e Mensal com dados fictícios. Confira a renovação mensal e o tratamento de uma contestação.
- Para reservas vencidas do Fundador com cartão, confira se o provedor ainda aceita pagamentos. Mantenha a vaga enquanto houver dúvida. A limpeza automática de assinaturas recorrentes não processa parcelamentos.
- Confira a habilitação da modalidade na conta comercial e as URLs de fatura. Alinhe os termos e o seletor de planos antes de habilitar os canais validados em produção.

[Guia de testes do Asaas](https://docs.asaas.com/docs/testando-pagamento-com-cart%C3%A3o-de-cr%C3%A9dito) · [Estornos](https://docs.asaas.com/docs/estornos)
