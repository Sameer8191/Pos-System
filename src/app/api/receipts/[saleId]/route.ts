import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { getReceipt } from "@/src/server/services/sales/receipt.service";

type Context = { params: Promise<{ saleId: string }> };
const paramsSchema = z.strictObject({ saleId: z.cuid2() });
const querySchema = z.strictObject({ storeId: z.cuid2() });

export const GET = async (request: NextRequest, { params }: Context) => {
  try {
    const [routeParams, query] = await Promise.all([
      params,
      Promise.resolve({ storeId: request.nextUrl.searchParams.get("storeId") }),
    ]);
    const parsedParams = paramsSchema.safeParse(routeParams);
    const parsedQuery = querySchema.safeParse(query);
    if (!parsedParams.success || !parsedQuery.success) {
      return NextResponse.json({ success: false, message: "Invalid sale ID or store ID" }, { status: 400 });
    }
    const user = await requireStorePermission(parsedQuery.data.storeId, "sales:read");
    const receipt = await getReceipt(
      parsedParams.data.saleId,
      user.organizationId,
      parsedQuery.data.storeId,
    );
    return NextResponse.json({ success: true, data: receipt }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};
