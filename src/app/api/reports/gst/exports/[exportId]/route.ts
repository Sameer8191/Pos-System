import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireStorePermission } from "@/src/server/auth/guard";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { db } from "@/src/server/prisma/db";

type Context = { params: Promise<{ exportId: string }> };

export async function GET(request: NextRequest, { params }: Context) {
  try {
    const query = z.cuid2().safeParse(request.nextUrl.searchParams.get("storeId"));
    const routeParams = z.cuid2().safeParse((await params).exportId);
    if (!query.success || !routeParams.success) {
      return NextResponse.json({ success: false, message: "Invalid export or store ID" }, { status: 400 });
    }
    const user = await requireStorePermission(query.data, "reports:read");
    const artifact = await db.orm.public.AuditLog.where({
      id: routeParams.data,
      tenantId: user.organizationId,
      storeId: query.data,
      action: "gst.export",
      entityType: "GstExport",
    }).first();
    if (!artifact) {
      return NextResponse.json({ success: false, message: "Export not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true, data: artifact.metadata });
  } catch (error) {
    return errorHandler(error);
  }
}
