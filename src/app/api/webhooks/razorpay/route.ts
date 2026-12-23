import { NextRequest, NextResponse } from "next/server";
import { verifyAndParseRazorpayWebhook } from "@/src/server/integrations/payments/razorpay.webhook";
import { createPayment } from "@/src/server/services/sales/payment.service";
import { findPaymentByClientId, findSaleForPayment } from "@/src/server/repositories/sales/payment.repo";
import AppError from "@/src/server/utils/error";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { createPaymentSchema } from "@/src/server/validators/sales/payment.schema";
import { fetchRazorpayOrder } from "@/src/server/integrations/payments/razorpay.service";

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;

export const POST = async (request: NextRequest) => {
  try {
    const rawBody = Buffer.from(await request.arrayBuffer());
    const verified = verifyAndParseRazorpayWebhook(
      rawBody,
      request.headers.get("x-razorpay-signature") ?? "",
      request.headers.get("x-razorpay-event-id"),
    );
    if (verified.event.event !== "payment.captured") {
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
    const order = record(orderResult);
    const orderNotes = record(order?.notes);
    if (
      order?.id !== orderId || order?.receipt !== saleId || order?.amount !== amount ||
      order?.currency !== "INR" || orderNotes?.saleId !== saleId ||
      orderNotes?.tenantId !== tenantId || orderNotes?.storeId !== storeId ||
      amount > sale.total
    ) throw new AppError("Payment webhook does not match the outstanding sale", 409);
    const existing = await findPaymentByClientId(`razorpay:${paymentId}`);
    if (existing) {
      if (existing.tenantId !== tenantId || existing.storeId !== storeId || existing.saleId !== saleId || existing.amount !== amount || existing.reference !== paymentId) {
        throw new AppError("Razorpay payment ID has already been used", 409);
      }
      return NextResponse.json({ success: true, received: true });
    }
    if (amount !== sale.total - sale.amountPaid) {
      throw new AppError("Payment webhook does not match the outstanding sale", 409);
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
    return NextResponse.json({ success: true, received: true });
  } catch (error) {
    return errorHandler(error);
  }
};
