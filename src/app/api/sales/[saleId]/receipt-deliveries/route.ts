import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { db } from "@/src/server/prisma/db";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { addNotificationJob } from "@/src/server/queues/producers";
import { WORKER_JOB_NAMES } from "@/src/server/queues";

type Context = { params: Promise<{ saleId: string }> };

export const GET = async (request: NextRequest, { params }: Context) => {
  try {
    const storeId = z.cuid2().parse(request.nextUrl.searchParams.get("storeId"));
    const saleId = z.cuid2().parse((await params).saleId);
    const user = await requireStorePermission(storeId, "sales:read");
    const deliveries = await db.orm.public.ReceiptChannelDelivery.where({
      tenantId: user.organizationId, storeId, saleId,
    }).all();
    return NextResponse.json({ success: true, data: deliveries });
  } catch (error) { return errorHandler(error); }
};

export const POST = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const storeId = z.cuid2().parse(request.nextUrl.searchParams.get("storeId"));
    const saleId = z.cuid2().parse((await params).saleId);
    const user = await requireStorePermission(storeId, "sales:create");
    const sale = await db.orm.public.Sale.where({ id: saleId, storeId, tenantId: user.organizationId }).first();
    if (!sale?.customerId) return NextResponse.json({ success: false, message: "Sale has no customer" }, { status: 404 });
    const customer = await db.orm.public.Customer.where({ id: sale.customerId, tenantId: user.organizationId }).first();
    if (!customer?.whatsappReceiptOptIn) return NextResponse.json({ success: false, message: "Customer has not opted in to WhatsApp receipts" }, { status: 409 });
    const delivery = await db.orm.public.ReceiptChannelDelivery.where({ tenantId: user.organizationId, storeId, saleId, channel: "WHATSAPP" }).first();
    if (delivery) await db.orm.public.ReceiptChannelDelivery.whereUnique({ id: delivery.id, tenantId: user.organizationId }).update({ status: "PENDING", lastError: null });
    await addNotificationJob(WORKER_JOB_NAMES.SEND_RECEIPT, { tenantId: user.organizationId, storeId, saleId, channels: ["WHATSAPP"] }, { jobId: `receipt-resend-${saleId}-${Date.now()}` });
    return NextResponse.json({ success: true, message: "WhatsApp receipt queued" }, { status: 202 });
  } catch (error) { return errorHandler(error); }
};
