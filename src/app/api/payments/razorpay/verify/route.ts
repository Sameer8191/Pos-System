import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { fetchRazorpayOrder, fetchRazorpayPayment, verifyRazorpayPaymentSignature } from "@/src/server/integrations/payments/razorpay.service";
import { findPaymentByClientId, findSaleForPayment } from "@/src/server/repositories/sales/payment.repo";
import { createPayment, getSaleOutstandingBalance } from "@/src/server/services/sales/payment.service";
import AppError from "@/src/server/utils/error";
import { parseJsonBody } from "@/src/server/utils/request";
import { createAuditLog } from "@/src/server/repositories/core/audit-log.repo";
import { db } from "@/src/server/prisma/db";

const schema = z.strictObject({
  storeId: z.cuid2(), saleId: z.cuid2(),
  razorpay_order_id: z.string().min(1).max(100),
  razorpay_payment_id: z.string().min(1).max(100),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
});
const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;

export async function POST(request: NextRequest) {
  try {
    assertSafeOrigin(request);
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, schema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    if (!verifyRazorpayPaymentSignature({
      orderId: parsed.data.razorpay_order_id,
      paymentId: parsed.data.razorpay_payment_id,
      signature: parsed.data.razorpay_signature,
    })) throw new AppError("Invalid payment signature", 400);

    const [orderResult, paymentResult, sale] = await Promise.all([
      fetchRazorpayOrder(parsed.data.razorpay_order_id),
      fetchRazorpayPayment(parsed.data.razorpay_payment_id),
      findSaleForPayment(parsed.data.saleId, user.organizationId, parsed.data.storeId),
    ]);
    if (!sale) throw new AppError("Sale not found", 404);
    const clientId = `razorpay:${parsed.data.razorpay_payment_id}`;
    const existing = await findPaymentByClientId(clientId, user.organizationId, parsed.data.storeId);
    const order = record(orderResult);
    const payment = record(paymentResult);
    const notes = record(order?.notes);
    const amount = await getSaleOutstandingBalance(sale.id, user.organizationId, parsed.data.storeId);
    if (
      order?.id !== parsed.data.razorpay_order_id || order?.receipt !== sale.id ||
      order?.currency !== "INR" ||
      notes?.saleId !== sale.id || notes?.tenantId !== user.organizationId || notes?.storeId !== parsed.data.storeId ||
      payment?.id !== parsed.data.razorpay_payment_id || payment?.order_id !== order.id ||
      typeof order?.amount !== "number" || payment?.amount !== order.amount || payment?.currency !== "INR" || payment?.status !== "captured"
    ) throw new AppError("Razorpay payment does not match the outstanding sale", 409);
    if (existing) {
      if (existing.tenantId !== user.organizationId || existing.storeId !== parsed.data.storeId || existing.saleId !== sale.id || existing.amount !== order.amount || existing.reference !== parsed.data.razorpay_payment_id) {
        throw new AppError("Razorpay payment ID has already been used", 409);
      }
      return NextResponse.json({ success: true, message: "Payment already recorded", data: existing });
    }
    if (String(sale.status) !== "COMPLETED" || amount <= 0 || order.amount !== amount) {
      const idempotencyKey = `razorpay-unmatched:${parsed.data.razorpay_payment_id}`;
      const existingAlert = await db.orm.public.AuditLog.where({ tenantId: user.organizationId, idempotencyKey }).first();
      if (!existingAlert) await createAuditLog({
        tenantId: user.organizationId, storeId: parsed.data.storeId, userId: user.userId,
        deviceId: null, action: "payment.razorpay.unmatched", entityType: "Sale", entityId: sale.id,
        idempotencyKey,
        metadata: { paymentId: parsed.data.razorpay_payment_id, orderId: parsed.data.razorpay_order_id, amount: order.amount, outstandingBalance: amount },
        ipAddress: null,
      });
      return NextResponse.json({ success: true, message: "Payment received and flagged for manager review", reviewRequired: true });
    }

    const result = await createPayment({
      clientId,
      storeId: parsed.data.storeId,
      saleId: sale.id,
      method: "OTHER",
      amount,
      reference: parsed.data.razorpay_payment_id,
    }, user.organizationId, parsed.data.storeId, user.userId);
    return NextResponse.json({ success: true, message: "Payment verified and recorded", data: result }, { status: 201 });
  } catch (error) { return errorHandler(error); }
}
