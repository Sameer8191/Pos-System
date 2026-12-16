import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import AppError from "../../utils/error";
import type {
  RazorpayWebhookEvent,
  VerifiedRazorpayWebhook,
} from "../../types/payment-gateway.types";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const verifyRazorpayWebhookSignature = (
  rawBody: Buffer | string,
  signature: string,
  secret = process.env.RAZORPAY_WEBHOOK_SECRET,
) => {
  if (!secret?.trim() || !/^[a-f0-9]{64}$/i.test(signature)) return false;

  const expected = createHmac("sha256", secret.trim())
    .update(rawBody)
    .digest();
  const supplied = Buffer.from(signature, "hex");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
};

/** Verify the raw payload before decoding it; do not pass parsed or re-serialized JSON. */
export const verifyAndParseRazorpayWebhook = (
  rawBody: Buffer | string,
  signature: string,
  eventId: string | null | undefined,
): VerifiedRazorpayWebhook => {
  if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
    throw new AppError("Invalid payment webhook signature", 401);
  }
  if (!eventId?.trim()) throw new AppError("Payment webhook event ID is required", 400);

  let decoded: unknown;
  try {
    decoded = JSON.parse(Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : rawBody);
  } catch {
    throw new AppError("Invalid payment webhook payload", 400);
  }
  if (!isRecord(decoded) || typeof decoded.event !== "string" || !isRecord(decoded.payload)) {
    throw new AppError("Invalid payment webhook payload", 400);
  }

  return {
    eventId: eventId.trim(),
    event: decoded as unknown as RazorpayWebhookEvent,
  };
};
