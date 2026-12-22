import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/src/server/auth/guard";
import { db } from "@/src/server/prisma/db";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
export const DELETE = async (request: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
  try {
    assertSafeOrigin(request);
    const actor = await requirePermission("users:manage");
    const { id } = await params;
    const invitation = await db.orm.public.UserInvitation.where({ id, tenantId: actor.organizationId, acceptedAt: null, revokedAt: null }).first();
    if (!invitation) return NextResponse.json({ success: false, message: "Pending invitation not found" }, { status: 404 });
    await db.orm.public.UserInvitation.whereUnique({ id }).update({ revokedAt: new Date() });
    return NextResponse.json({ success: true, message: "Invitation revoked" });
  } catch (error) { return errorHandler(error); }
};
