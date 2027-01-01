import { NextRequest, NextResponse } from "next/server";
import { requireAnyStorePermission, requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { deleteSupplier, getSupplier, updateSupplier } from "@/src/server/services/catalog/supplier.service";
import { updateSupplierSchema } from "@/src/server/validators/catalog/supplier.schema";
import { parseCuid2Param, parseJsonBody } from "@/src/server/utils/request";

type Context = { params: Promise<{ supplierId: string }> };

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const user = await requireAnyStorePermission("inventory:manage");
    const { supplierId } = await params;
    const valid = parseCuid2Param(supplierId, "supplier ID");
    if (!valid.ok) return valid.response;
    const data = await getSupplier(valid.data, user.organizationId);
    return NextResponse.json({ success: true, data });
  } catch (error) { return errorHandler(error); }
}

export async function PATCH(request: NextRequest, { params }: Context) {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { supplierId } = await params;
    const valid = parseCuid2Param(supplierId, "supplier ID");
    if (!valid.ok) return valid.response;
    const parsed = await parseJsonBody(request, updateSupplierSchema);
    if (!parsed.ok) return parsed.response;
    const data = await updateSupplier(valid.data, user.organizationId, parsed.data);
    return NextResponse.json({ success: true, message: "Supplier updated successfully", data });
  } catch (error) { return errorHandler(error); }
}

export async function DELETE(request: NextRequest, { params }: Context) {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const { supplierId } = await params;
    const valid = parseCuid2Param(supplierId, "supplier ID");
    if (!valid.ok) return valid.response;
    const data = await deleteSupplier(valid.data, user.organizationId);
    return NextResponse.json({ success: true, message: "Supplier deleted successfully", data });
  } catch (error) { return errorHandler(error); }
}
