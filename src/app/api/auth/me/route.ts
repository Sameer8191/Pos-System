import { NextResponse } from "next/server";
import { requireAuth } from "@/src/server/auth/guard";
import { db } from "@/src/server/prisma/db";
import { errorHandler } from "@/src/server/middleware/error-handler";

export async function GET() {
  try {
    const session = await requireAuth();
    const user = await db.orm.public.User.where({ id: session.userId, tenantId: session.organizationId }).first();
    if (!user) return NextResponse.json({ success: false, message: "User not found" }, { status: 404 });
    let stores: { id: string; name: string; code: string; role?: string }[];
    if (session.tenantRole === "OWNER" || session.tenantRole === "ADMIN") {
      stores = await db.orm.public.Store.where({ tenantId: session.organizationId, isActive: true, deletedAt: null })
        .select("id", "name", "code").all();
    } else if (session.sessionType === "PIN") {
      stores = await db.orm.public.Store.where({ id: session.storeId ?? "", tenantId: session.organizationId, isActive: true, deletedAt: null })
        .select("id", "name", "code").all();
    } else {
      const assignments = await db.orm.public.UserStore.where({ userId: session.userId, tenantId: session.organizationId }).all();
      const assignedStores = assignments.length
        ? await db.orm.public.Store.where({ tenantId: session.organizationId, isActive: true, deletedAt: null })
          .where((store) => store.id.in(assignments.map((assignment) => assignment.storeId)))
          .select("id", "name", "code").all()
        : [];
      const roles = new Map(assignments.map((assignment) => [assignment.storeId, String(assignment.role)]));
      stores = assignedStores.map((store) => ({ ...store, role: roles.get(store.id) }));
    }
    return NextResponse.json({ success: true, data: {
      tenantId: session.organizationId,
      pinnedStoreId: session.sessionType === "PIN" ? session.storeId ?? null : null,
      user: { id: user.id, name: user.name, email: user.email, tenantRole: session.tenantRole, sessionType: session.sessionType },
      stores,
    } });
  } catch (error) { return errorHandler(error); }
}
