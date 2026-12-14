# NEKA — integração de cobrança recorrente com Asaas

## Decisão de produto

- Provedor: **Asaas**.
- Periodicidades: **mensal** (`MONTHLY`) e **anual** (`YEARLY`).
- Moeda: BRL.
- Ambiente inicial: Sandbox.
- Forma de cobrança padrão: `UNDEFINED` (o Asaas define a experiência de pagamento aplicável). A configuração pode ser alterada no servidor para `BOLETO`, `PIX` ou `CREDIT_CARD` depois de validar a jornada comercial.
- Os valores dos planos ainda precisam ser definidos. O navegador nunca envia preço; o backend lê os valores configurados como secrets.

## Secrets das Edge Functions

Configure em `supabase secrets set` ou no painel Supabase → Edge Functions → Secrets:

```text
ASAAS_ENVIRONMENT=sandbox
ASAAS_API_KEY=<chave da conta Sandbox>
ASAAS_WEBHOOK_TOKEN=<token secreto longo definido no webhook Asaas>
NEKA_MONTHLY_PRICE_CENTS=<preço mensal em centavos>
NEKA_ANNUAL_PRICE_CENTS=<preço anual em centavos>
ASAAS_BILLING_TYPE=UNDEFINED
NEKA_ALLOWED_ORIGINS=http://localhost:5173,https://SEU-DOMINIO
```

O token configurado no webhook Asaas deve ser diferente da API Key do Asaas. O Supabase fornece `SUPABASE_URL`, `SUPABASE_ANON_KEY` (ou `SUPABASE_PUBLISHABLE_KEY`) e `SUPABASE_SERVICE_ROLE_KEY` ao runtime das funções. A origem do frontend deve estar listada em `NEKA_ALLOWED_ORIGINS`, incluindo protocolo e domínio exatos. Não copie a `service_role` para `.env.local`, para o frontend ou para o Git. Nunca adicione segredos ao `.env.example`.

Os dois preços precisam ser inteiros positivos em centavos, por exemplo `12990` representa R$ 129,90. Defina os preços comerciais antes de permitir contratação. A assinatura anual usa cobrança recorrente anual; ela não é parcelamento do plano anual.

## Aplicar em ambiente de desenvolvimento

1. Faça backup do projeto e do banco.
2. Confirme que as migrations anteriores da fundação multi-tenant e do catálogo/assinatura já foram aplicadas.
3. Revise a migration `20261123190001_asaas_billing_hardening.sql`.
4. Execute primeiro em projeto Supabase de desenvolvimento/staging:

```powershell
supabase migration list
supabase db push --dry-run
```

Se sua versão da CLI não suportar `--dry-run`, não improvise em produção. Use um projeto de desenvolvimento ou banco local para revisar e aplicar.

5. Configure os secrets de Sandbox.
6. Implante as funções:

```powershell
supabase functions deploy create-asaas-subscription
supabase functions deploy asaas-webhook --no-verify-jwt
```

A função pública de webhook não usa JWT Supabase porque o Asaas não envia um JWT do usuário. Ela valida o header `asaas-access-token` contra `ASAAS_WEBHOOK_TOKEN`. Não desligue essa validação.

7. No painel Asaas Sandbox, configure o webhook para:

```text
https://SEU-PROJETO.supabase.co/functions/v1/asaas-webhook
```

Configure o mesmo token secreto em `ASAAS_WEBHOOK_TOKEN` e selecione, no mínimo, os eventos:

- `SUBSCRIPTION_CREATED`
- `SUBSCRIPTION_UPDATED`
- `SUBSCRIPTION_INACTIVATED`
- `SUBSCRIPTION_DELETED`
- `PAYMENT_CONFIRMED`
- `PAYMENT_RECEIVED`
- `PAYMENT_OVERDUE`
- `PAYMENT_CREDIT_CARD_CAPTURE_REFUSED`
- `PAYMENT_REFUNDED`
- `PAYMENT_PARTIALLY_REFUNDED`
- `PAYMENT_CHARGEBACK_REQUESTED`
- `PAYMENT_CHARGEBACK_DISPUTE`
- `PAYMENT_RECEIVED_IN_CASH_UNDONE`

## Fluxo seguro implementado na fundação

- `create-asaas-subscription` exige JWT válido e confirma que o usuário é `owner` ou `admin` do escritório.
- O plano e o preço são validados no servidor; preço enviado pelo cliente é ignorado.
- O cliente Asaas é criado/associado por escritório.
- A assinatura é criada com referência interna opaca e estado local `pending`.
- A assinatura não libera acesso apenas por ser criada.
- `asaas-webhook` valida o token de webhook e registra o ID do evento para deduplicação.
- O webhook consulta a assinatura diretamente na API Asaas antes de atualizar a cobertura interna. A criação de assinatura também exige e-mail confirmado e papel `owner` ou `admin` no escritório.
- O acesso pago exige status `active` e `current_period_end` conhecido e futuro. Sem data de cobertura, o sistema falha fechado.

## Limites e testes obrigatórios antes de cobrar em produção

Esta entrega fornece a camada inicial de backend. Ainda é necessário:

- criar UI de planos/checkout e tela de cobrança;
- adicionar a função de consultar o estado de assinatura e disponibilizar o link da primeira cobrança caso o Asaas demore a gerá-lo;
- implementar cancelamento, atualização de cartão/meio de pagamento e reconciliação de falhas;
- tratar com precisão chargeback, reembolso parcial, pagamento em atraso e política de carência;
- executar testes ponta a ponta no Sandbox, incluindo repetição de webhook e falha de rede;
- aplicar `private.organization_has_paid_access()` às políticas RLS de todas as tabelas operacionais antes de armazenar dados jurídicos;
- definir política de cancelamento e termos de cobrança;
- definir os preços reais antes de habilitar a contratação.

**Não ative cobrança em produção ou receba dados jurídicos reais apenas por esta fundação estar implantada.** O fluxo precisa ser validado no Sandbox e as políticas RLS precisam cobrir todos os dados operacionais.

## Referências oficiais

- [Sandbox Asaas](https://docs.asaas.com/docs/sandbox)
- [Criar assinatura](https://docs.asaas.com/reference/create-new-subscription)
- [Eventos de assinatura](https://docs.asaas.com/docs/subscription-events)
- [Eventos de cobrança](https://docs.asaas.com/docs/payment-events)
- [Receber webhooks](https://docs.asaas.com/docs/receba-eventos-do-asaas-no-seu-endpoint-de-webhook)
- [Supabase Edge Functions](https://supabase.com/docs/guides/functions)
