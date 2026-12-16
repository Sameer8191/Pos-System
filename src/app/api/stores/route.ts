import { NextRequest, NextResponse } from "next/server";

import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  createStore,
  getStoresByTenantId,
} from "@/src/server/services/core/store.service";
import { createStoreSchema } from "@/src/server/validators/core/store.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const GET = async () => {
  try {
    const user = await requirePermission("settings:manage");
    const stores = await getStoresByTenantId(user.organizationId);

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
