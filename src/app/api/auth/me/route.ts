import { NextResponse } from "next/server";
import { requireAuth } from "@/src/server/auth/guard";
import { PERMISSIONS, hasStorePermission, hasTenantPermission, type Permission } from "@/src/server/auth/rbac";
import { db } from "@/src/server/prisma/db";
import { errorHandler } from "@/src/server/middleware/error-handler";

export async function GET() {
  try {
    const session = await requireAuth();
    const user = await db.orm.public.User.where({ id: session.userId, tenantId: session.organizationId }).first();
    if (!user) return NextResponse.json({ success: false, message: "User not found" }, { status: 404 });
    const tenant = await db.orm.public.Tenant.whereUnique({ id: session.organizationId }).first();
    if (!tenant || !tenant.isActive || tenant.deletedAt) {
      return NextResponse.json({ success: false, message: "Organization not found" }, { status: 404 });
    }
    let stores: { id: string; name: string; code: string; role: string | null; permissions: Permission[] }[];
    const assignments = await db.orm.public.UserStore.where({ userId: session.userId, tenantId: session.organizationId }).all();
    const roleByStore = new Map(assignments.map((assignment) => [assignment.storeId, assignment.role]));
    if (session.tenantRole === "OWNER" || session.tenantRole === "ADMIN") {
      stores = await db.orm.public.Store.where({ tenantId: session.organizationId, isActive: true, deletedAt: null })
        .select("id", "name", "code").all().then((rows) => rows.map((store) => ({
          ...store,
          role: roleByStore.get(store.id) ?? null,
          permissions: [...PERMISSIONS],
        })));
    } else if (session.sessionType === "PIN") {
      const store = await db.orm.public.Store.where({ id: session.storeId ?? "", tenantId: session.organizationId, isActive: true, deletedAt: null })
        .select("id", "name", "code").first();
      const role = store ? roleByStore.get(store.id) ?? null : null;
      stores = store ? [{
        ...store,
        role,
        permissions: role ? PERMISSIONS.filter((permission) => hasStorePermission(role, permission)) : [],
      }] : [];
    } else {
      const assignedStores = assignments.length
        ? await db.orm.public.Store.where({ tenantId: session.organizationId, isActive: true, deletedAt: null })
          .where((store) => store.id.in(assignments.map((assignment) => assignment.storeId)))
          .select("id", "name", "code").all()
        : [];
      stores = assignedStores.map((store) => {
        const role = roleByStore.get(store.id) ?? null;
        return {
          ...store,
          role,
          permissions: role ? PERMISSIONS.filter((permission) => hasStorePermission(role, permission)) : [],
        };
      });
    }
    const effectivePermissions = [...new Set([
      ...PERMISSIONS.filter((permission) => hasTenantPermission(session.tenantRole, permission)),
      ...stores.flatMap((store) => store.permissions),
    ])];
    return NextResponse.json({ success: true, data: {
      tenantId: session.organizationId,
      organization: { id: tenant.id, name: tenant.name, slug: tenant.slug },
      permissions: effectivePermissions,
      pinnedStoreId: session.sessionType === "PIN" ? session.storeId ?? null : null,
      user: { id: user.id, name: user.name, email: user.email, tenantRole: session.tenantRole, sessionType: session.sessionType },
      stores,
    } });
  } catch (error) { return errorHandler(error); }
}
