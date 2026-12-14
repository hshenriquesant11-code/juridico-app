import { createClient } from "@supabase/supabase-js";
import { jsonResponse } from "../_shared/http.ts";

const MAX_EVENT_ID_LENGTH = 255;
const MAX_EVENT_TYPE_LENGTH = 120;

function requiredEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Configuração ausente no servidor: ${name}`);
  return value;
}

function constantTimeEqual(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(
  source: Record<string, unknown> | undefined,
  key: string,
  maxLength = 255,
): string | null {
  const value = source?.[key];
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength
    ? value
    : null;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return jsonResponse(request, { error: "Método não permitido." }, 405);
  }

  try {
    const expectedToken = requiredEnv("ASAAS_WEBHOOK_TOKEN");
    if (
      expectedToken.length < 32 ||
      expectedToken.length > 255 ||
      /\s/.test(expectedToken)
    ) {
      throw new Error(
        "ASAAS_WEBHOOK_TOKEN deve conter de 32 a 255 caracteres sem espaços.",
      );
    }

    const receivedToken = request.headers.get("asaas-access-token") ?? "";
    if (!constantTimeEqual(receivedToken, expectedToken)) {
      return jsonResponse(request, { error: "Webhook não autorizado." }, 401);
    }

    let rawPayload: unknown;
    try {
      rawPayload = await request.json();
    } catch {
      return jsonResponse(request, { error: "JSON inválido." }, 400);
    }

    if (!isRecord(rawPayload)) {
      return jsonResponse(request, { error: "Evento inválido." }, 400);
    }

    const eventId = readString(rawPayload, "id", MAX_EVENT_ID_LENGTH);
    const eventType = readString(rawPayload, "event", MAX_EVENT_TYPE_LENGTH);
    if (!eventId || !eventType || eventType.length < 2) {
      return jsonResponse(request, { error: "Evento inválido." }, 400);
    }

    const subscription = isRecord(rawPayload.subscription)
      ? rawPayload.subscription
      : undefined;
    const payment = isRecord(rawPayload.payment)
      ? rawPayload.payment
      : undefined;

    const subscriptionId =
      readString(subscription, "id") ?? readString(payment, "subscription");
    const paymentId = readString(payment, "id");
    const externalReference =
      readString(subscription, "externalReference") ??
      readString(payment, "externalReference");
    const customerId =
      readString(subscription, "customer") ?? readString(payment, "customer");
    const resourceId = subscriptionId ?? paymentId;

    const admin = createClient(
      requiredEnv("SUPABASE_URL"),
      requiredEnv("SUPABASE_SERVICE_ROLE_KEY"),
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    // Persist only the identifiers needed for later processing. Do not store
    // the full Asaas payload, which may contain unnecessary customer data.
    const { error: insertError } = await admin
      .from("billing_webhook_events")
      .insert({
        provider: "asaas",
        provider_event_id: eventId,
        event_type: eventType,
        provider_resource_id: resourceId,
        provider_subscription_id: subscriptionId,
        provider_payment_id: paymentId,
        external_reference: externalReference,
        provider_customer_id: customerId,
        status: "pending",
        attempts: 0,
        next_attempt_at: new Date().toISOString(),
      });

    if (insertError?.code === "23505") {
      // Asaas delivers at least once. The unique event ID makes retries safe.
      // A separate scheduled worker is responsible for recovering failed work.
      return jsonResponse(request, { received: true, duplicate: true }, 200);
    }

    if (insertError) {
      console.error(
        "asaas-webhook could not persist event",
        insertError.message,
      );
      return jsonResponse(
        request,
        { error: "Não foi possível registrar o evento." },
        500,
      );
    }

    // HTTP 200 is returned only after the event is durably persisted.
    // A scheduled queue worker processes it independently of this request.
    return jsonResponse(request, { received: true, queued: true }, 200);
  } catch (error) {
    console.error(
      "asaas-webhook failed",
      error instanceof Error ? error.message : "Unknown error",
    );
    return jsonResponse(
      request,
      { error: "Falha ao receber notificação de cobrança." },
      500,
    );
  }
});
