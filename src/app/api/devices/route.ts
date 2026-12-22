import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth, requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { db } from "@/src/server/prisma/db";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { parseJsonBody } from "@/src/server/utils/request";

const enrollSchema = z.strictObject({ name: z.string().trim().min(1).max(100), deviceId: z.string().min(8).max(200), platform: z.enum(["ANDROID", "IOS", "WINDOWS", "MACOS", "LINUX", "WEB"]), storeId: z.cuid2() });

export const GET = async () => {
  try {
    const user = await requirePermission("settings:manage");
    const devices = await db.orm.public.Device.where({ tenantId: user.organizationId }).all();
    return NextResponse.json({ success: true, data: devices });
  } catch (error) { return errorHandler(error); }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const user = await requireAuth();
    const parsed = await parseJsonBody(request, enrollSchema);
    if (!parsed.ok) return parsed.response;
    await requireStorePermission(parsed.data.storeId, "sales:create");
    const store = await db.orm.public.Store.where({ id: parsed.data.storeId, tenantId: user.organizationId, isActive: true, deletedAt: null }).first();
    if (!store) return NextResponse.json({ success: false, message: "Store not found" }, { status: 404 });
    const existing = await db.orm.public.Device.whereUnique({ deviceId: parsed.data.deviceId }).first();
    if (existing) return NextResponse.json({ success: false, message: "Device is already registered" }, { status: 409 });
    const device = await db.orm.public.Device.create({ ...parsed.data, tenantId: user.organizationId, status: "PENDING" });
    return NextResponse.json({ success: true, message: "Device enrolled and awaiting approval", data: device }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
