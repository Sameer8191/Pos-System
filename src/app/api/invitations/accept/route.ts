import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/src/server/auth/password";
import { db } from "@/src/server/prisma/db";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { parseJsonBody } from "@/src/server/utils/request";
import { passwordBytesSchema } from "@/src/server/validators/core/auth.schema";
const schema = z.strictObject({ token: z.string().min(20), name: z.string().trim().min(2).max(50), password: z.string().min(8).pipe(passwordBytesSchema) });
export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const parsed = await parseJsonBody(request, schema);
    if (!parsed.ok) return parsed.response;
    const tokenHash = createHash("sha256").update(parsed.data.token).digest("hex");
    const invitation = await db.orm.public.UserInvitation.where({ tokenHash, acceptedAt: null, revokedAt: null }).first();
    if (!invitation || invitation.expiresAt <= new Date()) return NextResponse.json({ success: false, message: "Invitation is invalid or expired" }, { status: 400 });
    const existing = await db.orm.public.User.whereUnique({ email: invitation.email }).first();
    if (existing) return NextResponse.json({ success: false, message: "An account already exists for this email" }, { status: 409 });
    const stores = await db.orm.public.InvitationStore.where({ invitationId: invitation.id }).all();
    await db.transaction(async (tx) => {
      const accepted = await tx.orm.public.UserInvitation.where({ id: invitation.id, acceptedAt: null, revokedAt: null }).update({ acceptedAt: new Date() });
      if (!accepted) throw new Error("Invitation has already been used");
      const user = await tx.orm.public.User.create({ name: parsed.data.name, email: invitation.email, passwordHash: await hashPassword(parsed.data.password), tenantRole: invitation.tenantRole, tenantId: invitation.tenantId, isActive: true });
      for (const item of stores) await tx.orm.public.UserStore.create({ userId: user.id, tenantId: invitation.tenantId, storeId: item.storeId, role: item.role });
    });
    return NextResponse.json({ success: true, message: "Invitation accepted. You can now sign in." }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
