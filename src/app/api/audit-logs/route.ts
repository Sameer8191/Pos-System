import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { getAuditLogPageService } from "@/src/server/services/core/audit.service";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
  storeId: z.cuid2().optional(),
  userId: z.cuid2().optional(),
  deviceId: z.string().trim().min(1).max(128).optional(),
  action: z.string().trim().min(1).max(100).optional(),
  entityType: z.string().trim().min(1).max(100).optional(),
  entityId: z.string().trim().min(1).max(128).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
}).refine((value) => !value.from || !value.to || value.from <= value.to, {
  message: "Start date cannot be later than end date",
});

export async function GET(request: NextRequest) {
  try {
    const query = querySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
    if (!query.success) return NextResponse.json({ success: false, message: "Invalid query", errors: query.error.flatten() }, { status: 400 });
    const user = query.data.storeId
      ? await requireStorePermission(query.data.storeId, "settings:manage")
      : await requirePermission("settings:manage");
    const { page, limit, from, to, ...filters } = query.data;
    const data = await getAuditLogPageService(user.organizationId, {
      ...filters,
      ...(from && { from: new Date(from) }),
      ...(to && { to: new Date(to) }),
    }, { page, limit });
    return NextResponse.json({ success: true, data });
  } catch (error) { return errorHandler(error); }
}
