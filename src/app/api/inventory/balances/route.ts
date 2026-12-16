import { NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { getBalances } from "@/src/server/services/inventory/inventory.service";
import { inventoryBalanceQuerySchema } from "@/src/server/validators/inventory/inventory.schema";

export const GET = async (request: NextRequest) => {
  try {
    const query = inventoryBalanceQuerySchema.safeParse(
      Object.fromEntries(request.nextUrl.searchParams),
    );
    if (!query.success) {
      return NextResponse.json(
        { success: false, message: "Invalid query", errors: query.error.flatten() },
        { status: 400 },
      );
    }
    const user = await requireStorePermission(query.data.storeId, "inventory:manage");
    const data = await getBalances(query.data, user.organizationId);
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};
