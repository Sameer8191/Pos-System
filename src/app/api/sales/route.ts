import { after, NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { createSale } from "@/src/server/services/sales/sale.service";
import { createSaleSchema } from "@/src/server/validators/sales/sale.schema";
import { parseJsonBody } from "@/src/server/utils/request";
import { routeRateLimiting as rateLimiting } from "@/src/server/middleware/rate-limit";
import { runSaleAfterCreate } from "@/src/server/services/sales/sale-after-create.service";
import { listSales } from "@/src/server/services/sales/sale-query.service";
import { saleListQuerySchema } from "@/src/server/validators/sales/sale-query.schema";

export const GET = async (request: NextRequest) => {
  try {
    const parsed = saleListQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: "Invalid query", errors: parsed.error.flatten() },
        { status: 400 },
      );
    }
    const user = await requireStorePermission(parsed.data.storeId, "sales:read");
    const data = await listSales(user.organizationId, parsed.data);
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const rateLimitResponse = await rateLimiting(request);
    if (rateLimitResponse) return rateLimitResponse;
    const parsed = await parseJsonBody(request, createSaleSchema);
    if (!parsed.ok) return parsed.response;
    if (parsed.data.offlineSnapshot) return NextResponse.json({ success: false, message: "Offline sales must use sync" }, { status: 400 });
    const user = await requireStorePermission(parsed.data.storeId, "sales:create");
    if (parsed.data.discount > 0) await requireStorePermission(parsed.data.storeId, "sales:discount");
    const sale = await createSale(parsed.data, user.organizationId, user.userId);
    after(() => runSaleAfterCreate(user.organizationId, sale, parsed.data.receiptChannels, "sale"));
    return NextResponse.json({ success: true, message: "Sale completed", data: sale }, { status: 201 });
  } catch (error) {
    return errorHandler(error);
  }
};
