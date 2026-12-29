import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { getReceipt } from "@/src/server/services/sales/receipt.service";

type Context = { params: Promise<{ saleId: string }> };

export const GET = async (request: NextRequest, { params }: Context) => {
  try {
    const [routeParams, storeId] = await Promise.all([
      params,
      Promise.resolve(request.nextUrl.searchParams.get("storeId")),
    ]);
    const parsed = z.strictObject({ saleId: z.cuid2(), storeId: z.cuid2() }).safeParse({
      saleId: routeParams.saleId,
      storeId,
    });
    if (!parsed.success) {
      return NextResponse.json({ success: false, message: "Invalid sale ID or store ID" }, { status: 400 });
    }

    const user = await requireStorePermission(parsed.data.storeId, "sales:read");
    const receipt = await getReceipt(parsed.data.saleId, user.organizationId, parsed.data.storeId);
    return NextResponse.json({ success: true, data: receipt }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};
