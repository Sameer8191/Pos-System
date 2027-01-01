import { NextRequest, NextResponse } from "next/server";
import { requireAnyStorePermission, requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { createSupplier, listSuppliers } from "@/src/server/services/catalog/supplier.service";
import { createSupplierSchema, supplierQuerySchema } from "@/src/server/validators/catalog/supplier.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAnyStorePermission("inventory:manage");
    const query = supplierQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return NextResponse.json({ success: false, message: "Invalid query", errors: query.error.flatten() }, { status: 400 });
    const data = await listSuppliers(user.organizationId, query.data);
    return NextResponse.json({ success: true, data });
  } catch (error) { return errorHandler(error); }
}

export async function POST(request: NextRequest) {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const parsed = await parseJsonBody(request, createSupplierSchema);
    if (!parsed.ok) return parsed.response;
    const data = await createSupplier(parsed.data, user.organizationId);
    return NextResponse.json({ success: true, message: "Supplier created successfully", data }, { status: 201 });
  } catch (error) { return errorHandler(error); }
}
