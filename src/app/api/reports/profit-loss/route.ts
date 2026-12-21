import { NextRequest, NextResponse } from "next/server";
import { requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { getProfitLossReport } from "@/src/server/reports/profit-loss-report";
import { reportQuerySchema, parseReportQuery } from "../utils";

export async function GET(request: NextRequest) {
  try {
    const parsed = parseReportQuery(request, reportQuerySchema);
    if (!parsed.success) return NextResponse.json({ success: false, message: "Invalid query", errors: parsed.errors }, { status: 400 });
    const user = parsed.data.storeId ? await requireStorePermission(parsed.data.storeId, "reports:read") : await requirePermission("reports:read");
    const data = await getProfitLossReport(user.organizationId, parsed.data);
    return NextResponse.json({ success: true, data });
  } catch (error) { return errorHandler(error); }
}
