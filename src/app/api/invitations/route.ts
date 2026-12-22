import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/src/server/auth/guard";
import { db } from "@/src/server/prisma/db";
import { sendTransactionalEmail } from "@/src/server/integrations/notifications/email.service";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { parseJsonBody } from "@/src/server/utils/request";
const schema = z.strictObject({ email: z.email().trim().toLowerCase(), tenantRole: z.enum(["MEMBER", "ADMIN"]).default("MEMBER"), stores: z.array(z.strictObject({ storeId: z.cuid2(), role: z.enum(["MANAGER", "CASHIER"]) })) });
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const actor = await requirePermission("users:manage");
    const parsed = await parseJsonBody(request, schema);
    if (!parsed.ok) return parsed.response;
    if (parsed.data.tenantRole === "ADMIN" && actor.tenantRole !== "OWNER") return NextResponse.json({ success: false, message: "Only an owner can invite administrators" }, { status: 403 });
    const ids = parsed.data.stores.map((x) => x.storeId);
    if (new Set(ids).size !== ids.length) return NextResponse.json({ success: false, message: "Duplicate store assignments" }, { status: 400 });
    const stores = await db.orm.public.Store.where({ tenantId: actor.organizationId, isActive: true, deletedAt: null }).all();
    if (ids.some((id) => !stores.some((store) => store.id === id))) return NextResponse.json({ success: false, message: "One or more stores are unavailable" }, { status: 400 });
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const invitation = await db.transaction(async (tx) => {
      await tx.orm.public.UserInvitation.where({ tenantId: actor.organizationId, email: parsed.data.email, acceptedAt: null, revokedAt: null }).update({ revokedAt: new Date() });
      const created = await tx.orm.public.UserInvitation.create({ email: parsed.data.email, tokenHash: digest(token), tenantRole: parsed.data.tenantRole, expiresAt, tenantId: actor.organizationId, invitedById: actor.userId });
      for (const item of parsed.data.stores) await tx.orm.public.InvitationStore.create({ invitationId: created.id, tenantId: actor.organizationId, ...item });
      return created;
    });
    const baseUrl = process.env.APP_URL?.trim();
    if (!baseUrl) { await db.orm.public.UserInvitation.whereUnique({ id: invitation.id }).update({ revokedAt: new Date() }); throw new Error("APP_URL is not configured"); }
    const url = new URL("/accept-invitation", baseUrl); url.searchParams.set("token", token);
    try { await sendTransactionalEmail({ to: parsed.data.email, subject: "You are invited", text: `Accept your invitation within 7 days: ${url.toString()}` }); }
    catch (error) { await db.orm.public.UserInvitation.whereUnique({ id: invitation.id }).update({ revokedAt: new Date() }); throw error; }
    return NextResponse.json({ success: true, message: "Invitation sent", data: { id: invitation.id, email: invitation.email, expiresAt } }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
