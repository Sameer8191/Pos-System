import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import AppError from "../../utils/error";
import type {
  CreatePaymentGatewayOrder,
  PaymentGateway,
  PaymentGatewayOrder,
} from "../../types/payment-gateway.types";

const requiredEnv = (name: string) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
};

const credentials = () => ({
  keyId: requiredEnv("RAZORPAY_KEY_ID"),
  keySecret: requiredEnv("RAZORPAY_KEY_SECRET"),
});

const razorpayGet = async (path: string): Promise<unknown> => {
  const { keyId, keySecret } = credentials();
  let response: Response;
  try {
    response = await fetch(`https://api.razorpay.com/v1/${path}`, {
      headers: { Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}` },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch {
    throw new AppError("Payment gateway is unavailable", 502);
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new AppError("Payment gateway could not verify the payment", 502);
  return body;
};

export const fetchRazorpayOrder = (orderId: string) => razorpayGet(`orders/${encodeURIComponent(orderId)}`);
export const fetchRazorpayPayment = (paymentId: string) => razorpayGet(`payments/${encodeURIComponent(paymentId)}`);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const validateOrderInput = (input: CreatePaymentGatewayOrder) => {
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw new AppError("Payment amount must be a positive integer in paise", 400);
  }
  if (!/^[A-Z]{3}$/.test(input.currency)) {
    throw new AppError("Currency must be a 3-letter ISO code", 400);
  }
  if (!input.receipt.trim() || input.receipt.length > 40) {
    throw new AppError("Razorpay receipt must contain 1 to 40 characters", 400);
  }
};

export const getRazorpayKeyId = () => credentials().keyId;

export const createRazorpayOrder = async (
  input: CreatePaymentGatewayOrder,
): Promise<PaymentGatewayOrder> => {
  validateOrderInput(input);
  const { keyId, keySecret } = credentials();

  let response: Response;
  try {
    response = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: input.amount,
        currency: input.currency,
        receipt: input.receipt,
        ...(input.notes && { notes: input.notes }),
      }),
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
  } catch {
    throw new AppError("Payment gateway is unavailable", 502);
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new AppError("Payment gateway could not create the order", 502);
  }
  if (
    !isRecord(body) ||
    typeof body.id !== "string" ||
    typeof body.amount !== "number" ||
    typeof body.currency !== "string" ||
    typeof body.receipt !== "string" ||
    typeof body.status !== "string"
  ) {
    throw new AppError("Payment gateway returned an invalid order", 502);
  }

  return {
    id: body.id,
    amount: body.amount,
    currency: body.currency,
    receipt: body.receipt,
    status: body.status,
  };
};

export const verifyRazorpayPaymentSignature = (input: {
  orderId: string;
  paymentId: string;
  signature: string;
}) => {
  if (
    !input.orderId ||
    !input.paymentId ||
    !/^[a-f0-9]{64}$/i.test(input.signature)
  ) {
    return false;
  }

  const { keySecret } = credentials();
  const expected = createHmac("sha256", keySecret)
    .update(`${input.orderId}|${input.paymentId}`)
    .digest();
  const supplied = Buffer.from(input.signature, "hex");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
};

export const razorpayGateway: PaymentGateway = {
  createOrder: createRazorpayOrder,
  verifyPaymentSignature: verifyRazorpayPaymentSignature,
};
