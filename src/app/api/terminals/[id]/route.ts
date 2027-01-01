import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/src/server/auth/guard";
import { db } from "@/src/server/prisma/db";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { parseJsonBody } from "@/src/server/utils/request";
const schema = z.strictObject({ name: z.string().trim().min(1).max(100).optional(), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,2}$/).optional(), isActive: z.boolean().optional() }).refine((x) => Object.keys(x).length > 0);
export const PATCH = async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const { id } = await params;
    const parsed = await parseJsonBody(request, schema);
    if (!parsed.ok) return parsed.response;
    const terminal = await db.orm.public.Terminal.whereUnique({ id }).first();
    if (!terminal || !await db.orm.public.Store.where({ id: terminal.storeId, tenantId: user.organizationId }).first()) return NextResponse.json({ success: false, message: "Terminal not found" }, { status: 404 });
    if (parsed.data.code && parsed.data.code !== terminal.code) {
      const hasInvoices = await db.orm.public.InvoiceSequence.where({ terminalId: id, tenantId: user.organizationId }).first();
      if (hasInvoices) return NextResponse.json({ success: false, message: "Terminal code cannot change after invoices have been issued" }, { status: 409 });
    }
    const updated = await db.orm.public.Terminal.whereUnique({ id }).update({ ...parsed.data, ...(parsed.data.isActive === false ? { deletedAt: new Date() } : parsed.data.isActive === true ? { deletedAt: null } : {}) });
    if (parsed.data.isActive === false) await db.orm.public.Device.where({ terminalId: id }).update({ terminalId: null });
    return NextResponse.json({ success: true, data: updated });
  } catch (error) { return errorHandler(error); }
};
