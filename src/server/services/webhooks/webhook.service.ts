import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { db } from "@/src/server/prisma/db";
import type { FieldInputTypes } from "@/src/server/prisma/contract.d";
import { addNotificationJob } from "@/src/server/queues/producers";
import { WORKER_JOB_NAMES } from "@/src/server/queues";
import type { WebhookEvent } from "@/src/server/validators/webhook.schema";

const key = () => {
  const encoded = process.env.WEBHOOK_ENCRYPTION_KEY?.trim();
  if (!encoded) throw new Error("WEBHOOK_ENCRYPTION_KEY is required for webhook secrets");
  const value = Buffer.from(encoded, "base64");
  if (value.length !== 32) throw new Error("WEBHOOK_ENCRYPTION_KEY must be a base64 encoded 32-byte key");
  return value;
};

const encryptSecret = (secret: string) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64url")).join(".");
};

export const decryptWebhookSecret = (value: string) => {
  const [ivPart, tagPart, ciphertextPart] = value.split(".");
  if (!ivPart || !tagPart || !ciphertextPart) throw new Error("Invalid encrypted webhook secret");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(ivPart, "base64url"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertextPart, "base64url")), decipher.final()]).toString("utf8");
};

const isPrivateAddress = (address: string) => {
  if (isIP(address) === 4) {
    const octets = address.split(".").map(Number);
    return octets[0] === 0 || octets[0] === 10 || octets[0] === 127 ||
      (octets[0] === 169 && octets[1] === 254) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168) ||
      (octets[0] === 192 && octets[1] === 0 && octets[2] === 0) ||
      (octets[0] === 192 && octets[1] === 88 && octets[2] === 99) ||
      (octets[0] === 198 && (octets[1] === 18 || octets[1] === 19)) ||
      (octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127) || octets[0] >= 224;
  }
  const normalized = address.toLowerCase().split("%", 1)[0];
  return normalized === "::" || normalized === "::1" || normalized.startsWith("fc") ||
    normalized.startsWith("fd") || /^fe[89ab]/.test(normalized) ||
    normalized.startsWith("::ffff:") || normalized.startsWith("2001:db8:");
};

export const resolveWebhookTarget = async (input: string) => {
  const url = new URL(input);
  if (url.protocol !== "https:" || url.username || url.password || url.port && url.port !== "443") {
    throw new Error("Webhook URL must use HTTPS without credentials or a nonstandard port");
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  if (hostname === "localhost" || hostname.endsWith(".localhost") || hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    throw new Error("Webhook URL cannot target a local or internal host");
  }
  const addresses = isIP(hostname)
    ? [{ address: hostname }]
    : await lookup(hostname, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new Error("Webhook URL resolves to a private or reserved address");
  }
  return { url, address: addresses[0].address, family: isIP(addresses[0].address) };
};

export const validateWebhookUrl = async (input: string) => (await resolveWebhookTarget(input)).url.toString();

const publicEndpoint = ({ secret: _secret, ...endpoint }: { secret: string } & Record<string, unknown>) => {
  void _secret;
  return endpoint;
};

export const listWebhookEndpoints = async (tenantId: string) => {
  const endpoints = await db.orm.public.WebhookEndpoint.where({ tenantId }).orderBy((item) => item.createdAt.desc()).all();
  return endpoints.map((endpoint) => publicEndpoint(endpoint as never));
};

export const createWebhookEndpoint = async (tenantId: string, input: { url: string; secret: string; events: WebhookEvent[] }) => {
  const url = await validateWebhookUrl(input.url);
  const endpoint = await db.orm.public.WebhookEndpoint.create({
    tenantId, url, secret: encryptSecret(input.secret), events: input.events, isActive: true,
  });
  return publicEndpoint(endpoint as never);
};

export const updateWebhookEndpoint = async (tenantId: string, id: string, input: { url?: string; secret?: string; events?: WebhookEvent[]; isActive?: boolean }) => {
  const existing = await db.orm.public.WebhookEndpoint.whereUnique({ id, tenantId }).first();
  if (!existing) return null;
  const endpoint = await db.orm.public.WebhookEndpoint.whereUnique({ id, tenantId }).update({
    ...(input.url ? { url: await validateWebhookUrl(input.url) } : {}),
    ...(input.secret ? { secret: encryptSecret(input.secret) } : {}),
    ...(input.events ? { events: input.events } : {}),
    ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
  });
  return endpoint ? publicEndpoint(endpoint as never) : null;
};

export const deleteWebhookEndpoint = async (tenantId: string, id: string) => {
  const endpoint = await db.orm.public.WebhookEndpoint.whereUnique({ id, tenantId }).first();
  if (!endpoint) return false;
  // Keep delivery history and satisfy the endpoint FK by disabling it.
  await db.orm.public.WebhookEndpoint.whereUnique({ id, tenantId }).update({ isActive: false });
  return true;
};

export const enqueueWebhookDelivery = async (tenantId: string, deliveryId: string, delay = 0, attempts = 0) => {
  await addNotificationJob(
    WORKER_JOB_NAMES.WEBHOOK_RETRY,
    { tenantId, deliveryId },
    { jobId: `webhook-${deliveryId}-${attempts}`, delay },
  );
};

/** Reconciles durable pending rows with BullMQ after a process or Redis outage. */
export const enqueuePendingWebhookDeliveries = async (tenantId?: string) => {
  const rows = await db.orm.public.WebhookDelivery.where({ status: "PENDING", ...(tenantId ? { tenantId } : {}) }).all();
  for (const row of rows) {
    const delay = Math.max(0, row.nextAttemptAt.getTime() - Date.now());
    await enqueueWebhookDelivery(row.tenantId, row.id, delay, row.attempts);
  }
  return rows.length;
};

export const createWebhookDeliveries = async (
  client: Pick<typeof db, "orm">,
  tenantId: string,
  event: WebhookEvent,
  payload: Record<string, unknown>,
) => {
  const endpoints = await client.orm.public.WebhookEndpoint.where({ tenantId, isActive: true }).all();
  const matching = endpoints.filter((endpoint) => endpoint.events.includes(event));
  const rows = [];
  for (const endpoint of matching) {
    rows.push(await client.orm.public.WebhookDelivery.create({
      tenantId, endpointId: endpoint.id, event,
      payload: payload as FieldInputTypes["public"]["WebhookDelivery"]["payload"],
      status: "PENDING", attempts: 0, nextAttemptAt: new Date(),
    }));
  }
  return rows;
};
