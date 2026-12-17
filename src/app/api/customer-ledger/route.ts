import { NextRequest, NextResponse } from "next/server";
import { requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { listCustomerLedger, recordCustomerPayment } from "@/src/server/services/sales/customer-ledger.service";
import { customerLedgerQuerySchema, recordCustomerPaymentSchema } from "@/src/server/validators/sales/customer-ledger.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const GET = async (request: NextRequest) => {
  try {
    const query = customerLedgerQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return NextResponse.json({ success: false, message: "Invalid query", errors: query.error.flatten() }, { status: 400 });
    const user = query.data.storeId ? await requireStorePermission(query.data.storeId, "sales:read") : await requirePermission("sales:read");
    const data = await listCustomerLedger(user.organizationId, query.data);
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const parsed = await parseJsonBody(request, recordCustomerPaymentSchema);
    if (!parsed.ok) return parsed.response;
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    const data = await recordCustomerPayment(parsed.data, user.organizationId, user.userId);
    return NextResponse.json({ success: true, message: "Customer payment recorded", data }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
