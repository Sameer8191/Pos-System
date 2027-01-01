import { NextRequest, NextResponse } from "next/server";
import { verifyAndParseRazorpayWebhook } from "@/src/server/integrations/payments/razorpay.webhook";
import { createPayment } from "@/src/server/services/sales/payment.service";
import { findPaymentByClientId, findSaleForPayment } from "@/src/server/repositories/sales/payment.repo";
import AppError from "@/src/server/utils/error";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { createPaymentSchema } from "@/src/server/validators/sales/payment.schema";
import { fetchRazorpayOrder } from "@/src/server/integrations/payments/razorpay.service";
import { createHash } from "node:crypto";
import { db } from "@/src/server/prisma/db";
import { getSaleOutstandingBalance } from "@/src/server/services/sales/payment.service";
import { createAuditLog } from "@/src/server/repositories/core/audit-log.repo";

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

const recordProcessedEvent = async (eventId: string, payloadHash: string) => {
  try {
    await db.orm.public.PaymentWebhookEvent.create({ provider: "RAZORPAY", eventId, payloadHash });
  } catch (error) {
    const existing = await db.orm.public.PaymentWebhookEvent.where({ provider: "RAZORPAY", eventId }).first();
    if (!existing || existing.payloadHash !== payloadHash) throw error;
  }
};

export const POST = async (request: NextRequest) => {
  try {
    const maxBytes = 1_048_576;
    const contentLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > maxBytes) return NextResponse.json({ success: false, message: "Request body too large" }, { status: 413 });
    const rawBody = Buffer.from(await request.arrayBuffer());
    if (rawBody.byteLength > maxBytes) return NextResponse.json({ success: false, message: "Request body too large" }, { status: 413 });
    const verified = verifyAndParseRazorpayWebhook(
      rawBody,
      request.headers.get("x-razorpay-signature") ?? "",
      request.headers.get("x-razorpay-event-id"),
    );
    const payloadHash = createHash("sha256").update(rawBody).digest("hex");
    const priorEvent = await db.orm.public.PaymentWebhookEvent.where({ provider: "RAZORPAY", eventId: verified.eventId }).first();
    if (priorEvent) {
      if (priorEvent.payloadHash !== payloadHash) throw new AppError("Webhook event ID was reused with different content", 409);
      return NextResponse.json({ success: true, received: true, duplicate: true });
    }
    if (verified.event.event !== "payment.captured") {
      await recordProcessedEvent(verified.eventId, payloadHash);
      return NextResponse.json({ success: true, received: true });
    }

    const payment = record(verified.event.payload.payment);
    const entity = record(payment?.entity);
    const notes = record(entity?.notes);
    const saleId = notes?.saleId;
    const tenantId = notes?.tenantId;
    const storeId = notes?.storeId;
    const paymentId = entity?.id;
    const orderId = entity?.order_id;
    const amount = entity?.amount;
    if (
      typeof saleId !== "string" || typeof tenantId !== "string" ||
      typeof storeId !== "string" || typeof paymentId !== "string" || typeof orderId !== "string" ||
      typeof amount !== "number" || !Number.isSafeInteger(amount)
    ) throw new AppError("Payment webhook is missing order details", 400);

    const [sale, orderResult] = await Promise.all([
      findSaleForPayment(saleId, tenantId, storeId),
      fetchRazorpayOrder(orderId),
    ]);
    if (!sale) throw new AppError("Payment sale was not found", 404);
    const outstandingBalance = await getSaleOutstandingBalance(sale.id, tenantId, storeId);
    const order = record(orderResult);
    const orderNotes = record(order?.notes);
    if (
      order?.id !== orderId || order?.receipt !== saleId || order?.amount !== amount ||
      order?.currency !== "INR" || orderNotes?.saleId !== saleId ||
      orderNotes?.tenantId !== tenantId || orderNotes?.storeId !== storeId ||
      amount > sale.total
    ) throw new AppError("Payment webhook does not match the outstanding sale", 409);
    const existing = await findPaymentByClientId(`razorpay:${paymentId}`, sale.tenantId, sale.storeId);
    if (existing) {
      if (existing.tenantId !== tenantId || existing.storeId !== storeId || existing.saleId !== saleId || existing.amount !== amount || existing.reference !== paymentId) {
        throw new AppError("Razorpay payment ID has already been used", 409);
      }
      await recordProcessedEvent(verified.eventId, payloadHash);
      return NextResponse.json({ success: true, received: true });
    }
    if (amount !== outstandingBalance) {
      const idempotencyKey = `razorpay-unmatched:${paymentId}`;
      const flagged = await db.orm.public.AuditLog.where({ tenantId, storeId, action: "payment.razorpay.unmatched", idempotencyKey }).first();
      if (!flagged) await createAuditLog({
        tenantId, storeId, userId: sale.cashierId, deviceId: null,
        action: "payment.razorpay.unmatched", entityType: "Sale", entityId: sale.id,
        idempotencyKey,
        metadata: { paymentId, orderId, amount, outstandingBalance }, ipAddress: null,
      });
      await recordProcessedEvent(verified.eventId, payloadHash);
      return NextResponse.json({ success: true, received: true, reviewRequired: true });
    }
    const input = createPaymentSchema.parse({
      clientId: `razorpay:${paymentId}`,
      saleId,
      storeId,
      method: "OTHER",
      amount,
      reference: paymentId,
    });
    await createPayment(input, tenantId, storeId, sale.cashierId);
    await recordProcessedEvent(verified.eventId, payloadHash);
    return NextResponse.json({ success: true, received: true });
  } catch (error) {
    return errorHandler(error);
  }
};
