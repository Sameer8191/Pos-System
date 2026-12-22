import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/src/server/auth/guard";
import { db } from "@/src/server/prisma/db";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { parseJsonBody } from "@/src/server/utils/request";

const actionSchema = z.strictObject({ action: z.enum(["approve", "revoke"]), terminalId: z.cuid2().nullable().optional() });
export const PATCH = async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const { id } = await params;
    const parsed = await parseJsonBody(request, actionSchema);
    if (!parsed.ok) return parsed.response;
    const device = await db.orm.public.Device.where({ id, tenantId: user.organizationId }).first();
    if (!device) return NextResponse.json({ success: false, message: "Device not found" }, { status: 404 });
    if (parsed.data.terminalId) {
      const terminal = await db.orm.public.Terminal.where({ id: parsed.data.terminalId, storeId: device.storeId, isActive: true, deletedAt: null }).first();
      if (!terminal) return NextResponse.json({ success: false, message: "Active terminal not found for this store" }, { status: 400 });
    }
    const now = new Date();
    const update = parsed.data.action === "approve"
      ? { status: "ACTIVE" as const, approvedAt: now, revokedAt: null, terminalId: parsed.data.terminalId ?? device.terminalId }
      : { status: "REVOKED" as const, revokedAt: now };
    const result = await db.transaction(async (tx) => {
      const updated = await tx.orm.public.Device.whereUnique({ id }).update(update);
      if (parsed.data.action === "revoke") await tx.orm.public.Session.where({ deviceId: id, revokedAt: null }).update({ revokedAt: now });
      return updated;
    });
    return NextResponse.json({ success: true, data: result });
  } catch (error) { return errorHandler(error); }
};
