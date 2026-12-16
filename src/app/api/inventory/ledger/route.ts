import { NextRequest, NextResponse } from "next/server";
import { requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { getLedger } from "@/src/server/services/inventory/inventory.service";
import { stockLedgerQuerySchema } from "@/src/server/validators/inventory/inventory.schema";

export const GET = async (request: NextRequest) => {
  try {
    const query = stockLedgerQuerySchema.safeParse(
      Object.fromEntries(request.nextUrl.searchParams),
    );
    if (!query.success) {
      return NextResponse.json(
        { success: false, message: "Invalid query", errors: query.error.flatten() },
        { status: 400 },
      );
    }
    const user = query.data.storeId
      ? await requireStorePermission(query.data.storeId, "inventory:manage")
      : await requirePermission("inventory:manage");
    const data = await getLedger(query.data, user.organizationId);
    return NextResponse.json({ success: true, data }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};
