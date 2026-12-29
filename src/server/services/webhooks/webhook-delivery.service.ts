import "server-only";
import { createHmac } from "node:crypto";
import { request } from "node:https";
import { db } from "@/src/server/prisma/db";
import { decryptWebhookSecret, enqueueWebhookDelivery, resolveWebhookTarget } from "./webhook.service";

const retryDelays = [0, 30_000, 120_000, 600_000, 1_800_000] as const;
const timeoutMs = 10_000;

const postPinned = (target: Awaited<ReturnType<typeof resolveWebhookTarget>>, headers: Record<string, string>, body: string) =>
  new Promise<number>((resolve, reject) => {
    const outgoing = request(target.url, {
      method: "POST",
      headers,
      // Pin the connection to the address that passed the private-IP check.
      // TLS still uses the URL hostname for SNI and certificate validation.
      lookup: (_hostname, options, callback) =>
        options.all
          ? callback(null, [{ address: target.address, family: target.family }])
          : callback(null, target.address, target.family),
    }, (response) => {
      const statusCode = response.statusCode ?? 0;
      response.resume();
      response.once("end", () => resolve(statusCode));
      response.once("error", reject);
    });
    outgoing.setTimeout(timeoutMs, () => outgoing.destroy(new Error("Webhook request timed out")));
    outgoing.once("error", reject);
    outgoing.end(body);
  });

export const deliverWebhook = async (tenantId: string, deliveryId: string) => {
  const delivery = await db.orm.public.WebhookDelivery.whereUnique({ id: deliveryId, tenantId }).first();
  if (!delivery || delivery.status !== "PENDING") {
    return { deliveryId, status: delivery?.status === "DELIVERED" ? "ALREADY_DELIVERED" as const : "NOT_RETRYABLE" as const };
  }
  if (delivery.nextAttemptAt.getTime() > Date.now()) {
    await enqueueWebhookDelivery(tenantId, delivery.id, delivery.nextAttemptAt.getTime() - Date.now(), delivery.attempts);
    return { deliveryId, status: "NOT_RETRYABLE" as const };
  }
  const endpoint = await db.orm.public.WebhookEndpoint.whereUnique({ id: delivery.endpointId, tenantId }).first();
  if (!endpoint?.isActive) {
    await db.orm.public.WebhookDelivery.whereUnique({ id: delivery.id, tenantId }).update({ status: "FAILED", lastError: "Endpoint is inactive" });
    return { deliveryId, status: "NOT_RETRYABLE" as const };
  }

  const attempt = delivery.attempts + 1;
  let statusCode: number | null = null;
  let errorMessage: string | null = null;
  let retryable = false;
  try {
    // Re-resolve on every attempt and reject private/internal targets.
    const target = await resolveWebhookTarget(endpoint.url);
    const body = JSON.stringify(delivery.payload);
    const signature = createHmac("sha256", decryptWebhookSecret(endpoint.secret)).update(body).digest("hex");
    statusCode = await postPinned(target, {
        "content-type": "application/json",
        "x-webhook-delivery": delivery.id,
        "x-webhook-event": delivery.event,
        "x-webhook-signature": `sha256=${signature}`,
      }, body);
    retryable = statusCode === 408 || statusCode === 429 || statusCode >= 500;
    if (statusCode >= 200 && statusCode < 300) {
      await db.orm.public.WebhookDelivery.whereUnique({ id: delivery.id, tenantId }).update({
        status: "DELIVERED", attempts: attempt, lastStatusCode: statusCode, lastError: null, deliveredAt: new Date(),
      });
      return { deliveryId, status: "DELIVERED" as const };
    }
    errorMessage = `Webhook receiver returned HTTP ${statusCode}`;
  } catch (error) {
    errorMessage = error instanceof Error ? error.message.slice(0, 500) : "Webhook request failed";
    retryable = !errorMessage.startsWith("Webhook URL must use HTTPS") &&
      !errorMessage.startsWith("Webhook URL cannot target") &&
      !errorMessage.startsWith("Webhook URL resolves to a private or reserved address");
  }

  const canRetry = retryable && attempt < retryDelays.length;
  const nextAttemptAt = canRetry ? new Date(Date.now() + retryDelays[attempt]!) : delivery.nextAttemptAt;
  await db.orm.public.WebhookDelivery.whereUnique({ id: delivery.id, tenantId }).update({
    attempts: attempt,
    lastStatusCode: statusCode,
    lastError: errorMessage,
    status: canRetry ? "PENDING" : "FAILED",
    ...(canRetry ? { nextAttemptAt } : {}),
  });
  if (canRetry) {
    await enqueueWebhookDelivery(tenantId, delivery.id, nextAttemptAt.getTime() - Date.now(), attempt);
  }
  return { deliveryId, status: "NOT_RETRYABLE" as const };
};
