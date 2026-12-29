import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { db } from "@/src/server/prisma/db";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { createInvoiceNumber } from "@/src/server/services/sales/invoice.service";
import { getReceipt } from "@/src/server/services/sales/receipt.service";
import { parseJsonBody } from "@/src/server/utils/request";

const createInvoiceSchema = z.strictObject({
  storeId: z.cuid2(),
  terminalId: z.cuid2(),
  saleId: z.cuid2(),
});

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, createInvoiceSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    const session = await (await import("@/src/server/prisma/db")).db.orm.public.Session.whereUnique({ id: user.sessionId }).first();
    if (session?.deviceId) {
      const device = await (await import("@/src/server/prisma/db")).db.orm.public.Device.whereUnique({ id: session.deviceId }).first();
      if (!device || device.status !== "ACTIVE" || device.storeId !== parsed.data.storeId || device.terminalId !== parsed.data.terminalId) {
        return NextResponse.json({ success: false, message: "Terminal is not assigned to this authenticated device" }, { status: 403 });
      }
    }
    const sale = await db.orm.public.Sale.where({
      id: parsed.data.saleId,
      tenantId: user.organizationId,
      storeId: parsed.data.storeId,
    }).first();
    if (!sale) {
      return NextResponse.json({ success: false, message: "Sale not found" }, { status: 404 });
    }
    const invoiceNumber = await createInvoiceNumber(
      parsed.data.terminalId,
      parsed.data.storeId,
      user.organizationId,
      sale.createdAt,
      parsed.data.saleId,
    );
    const invoice = parsed.data.saleId
      ? await getReceipt(parsed.data.saleId, user.organizationId, parsed.data.storeId)
      : null;
    return NextResponse.json(
      { success: true, message: invoice ? "Invoice generated" : "Invoice number reserved", data: { invoiceNumber, invoice } },
      { status: 201 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
