import { NextRequest, NextResponse } from "next/server";
import { requireAnyStorePermission, requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { createTaxRate, getTaxRatesByTenantId } from "@/src/server/services/catalog/tax-rate.service";
import { createTaxRateSchema } from "@/src/server/validators/catalog/tax-rate.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const GET = async () => {
  try {
    const user = await requireAnyStorePermission("products:read");
    return NextResponse.json({ success: true, data: await getTaxRatesByTenantId(user.organizationId) }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const parsed = await parseJsonBody(request, createTaxRateSchema);
    if (!parsed.ok) return parsed.response;
    const taxRate = await createTaxRate(parsed.data, user.organizationId);
    return NextResponse.json({ success: true, message: "Tax rate created successfully", data: taxRate }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
