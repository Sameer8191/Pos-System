import { NextRequest, NextResponse } from "next/server";

import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { importProducts } from "@/src/server/services/catalog/product.service";
import { productImportSchema } from "@/src/server/validators/catalog/product-import.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("products:manage");
    const parsed = await parseJsonBody(request, productImportSchema);
    if (!parsed.ok) return parsed.response;

    const created = await importProducts(parsed.data, user.organizationId);
    return NextResponse.json(
      {
        success: true,
        message: "Products imported successfully",
        data: { imported: created.length },
      },
      { status: 201 },
    );
  } catch (error) { return errorHandler(error); }
};
