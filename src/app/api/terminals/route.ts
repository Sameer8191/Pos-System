import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/src/server/auth/guard";
import { db } from "@/src/server/prisma/db";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { parseJsonBody } from "@/src/server/utils/request";

const terminalSchema = z.strictObject({ storeId: z.cuid2(), name: z.string().trim().min(1).max(100), code: z.string().trim().toUpperCase().min(1).max(2).regex(/^[A-Z0-9]+$/) });
export const GET = async (request: NextRequest) => {
  try {
    const user = await requirePermission("settings:manage");
    const storeId = request.nextUrl.searchParams.get("storeId");
    if (storeId && !await db.orm.public.Store.where({ id: storeId, tenantId: user.organizationId }).first()) return NextResponse.json({ success: false, message: "Store not found" }, { status: 404 });
    const stores = await db.orm.public.Store.where({ tenantId: user.organizationId }).all();
    const storeIds = new Set(stores.map((store) => store.id));
    const terminals = await db.orm.public.Terminal.where(storeId ? { storeId } : {}).all();
    const data = terminals.filter((terminal) => storeIds.has(terminal.storeId));
    return NextResponse.json({ success: true, data });
  } catch (error) { return errorHandler(error); }
};
export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const parsed = await parseJsonBody(request, terminalSchema);
    if (!parsed.ok) return parsed.response;
    const store = await db.orm.public.Store.where({ id: parsed.data.storeId, tenantId: user.organizationId, isActive: true, deletedAt: null }).first();
    if (!store) return NextResponse.json({ success: false, message: "Store not found" }, { status: 404 });
    const terminal = await db.orm.public.Terminal.create({ ...parsed.data, isActive: true });
    return NextResponse.json({ success: true, data: terminal }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
