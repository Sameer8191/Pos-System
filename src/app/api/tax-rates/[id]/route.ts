import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { deleteTaxRate, getTaxRate, updateTaxRate } from "@/src/server/services/tax-rate.service";
import { updateTaxRateSchema } from "@/src/server/validators/tax-rate.schema";
import { parseJsonBody } from "@/src/server/utils/request";

type RouteContext = { params: Promise<{ id: string }> };
export const GET = async (_request: NextRequest, { params }: RouteContext) => {
  try {
    const user = await requirePermission("products:manage");
    const { id } = await params;
    return NextResponse.json({ success: true, data: await getTaxRate(id, user.organizationId) }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
export const PATCH = async (request: NextRequest, { params }: RouteContext) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { id } = await params;
    const parsed = await parseJsonBody(request, updateTaxRateSchema);
    if (!parsed.ok) return parsed.response;
    const taxRate = await updateTaxRate(id, user.organizationId, parsed.data);
    return NextResponse.json({ success: true, message: "Tax rate updated successfully", data: taxRate }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
export const DELETE = async (request: NextRequest, { params }: RouteContext) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { id } = await params;
    await deleteTaxRate(id, user.organizationId);
    return NextResponse.json({ success: true, message: "Tax rate deleted successfully" }, { status: 200 });
  } catch (error) { return errorHandler(error); }
};
