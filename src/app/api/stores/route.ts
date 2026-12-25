import { NextRequest, NextResponse } from "next/server";

import { requireAuth, requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  createStore,
  getStoresByTenantId,
} from "@/src/server/services/core/store.service";
import { createStoreSchema } from "@/src/server/validators/core/store.schema";
import { parseJsonBody } from "@/src/server/utils/request";
import { db } from "@/src/server/prisma/db";

const dbStoresForUser = async (userId: string, tenantId: string, stores: Awaited<ReturnType<typeof getStoresByTenantId>>) => {
  const assignments = await db.orm.public.UserStore.where({ userId, tenantId }).all();
  const assigned = new Set(assignments.map((row) => row.storeId));
  return stores.filter((store) => assigned.has(store.id));
};

export const GET = async () => {
  try {
    const user = await requireAuth();
    const allStores = await getStoresByTenantId(user.organizationId);
    const stores = user.tenantRole === "OWNER" || user.tenantRole === "ADMIN"
      ? allStores
      : user.sessionType === "PIN"
        ? allStores.filter((store) => store.id === user.storeId)
        : await dbStoresForUser(user.userId, user.organizationId, allStores);

    return NextResponse.json({ success: true, data: stores }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");

    const parsed = await parseJsonBody(request, createStoreSchema);
    if (!parsed.ok) return parsed.response;
    const store = await createStore(parsed.data, user.organizationId);
    return NextResponse.json(
      { success: true, message: "Store created successfully", data: store },
      { status: 201 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
