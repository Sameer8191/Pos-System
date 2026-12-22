import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { rateLimiting } from "@/src/server/middleware/rate-limit";
import { createInvoiceNumber } from "@/src/server/services/sales/invoice.service";
import { getReceipt } from "@/src/server/services/sales/receipt.service";
import { parseJsonBody } from "@/src/server/utils/request";

const createInvoiceSchema = z.strictObject({
  storeId: z.cuid2(),
  terminalId: z.cuid2(),
  saleId: z.cuid2().optional(),
});

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const limited = await rateLimiting(request);
    if (limited) return limited;
    const parsed = await parseJsonBody(request, createInvoiceSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    const invoiceNumber = await createInvoiceNumber(
      parsed.data.terminalId,
      parsed.data.storeId,
      user.organizationId,
      new Date(),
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
