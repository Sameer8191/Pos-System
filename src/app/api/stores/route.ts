import { NextRequest, NextResponse } from "next/server";

import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  createStore,
  getStoresByTenantId,
} from "@/src/server/services/store.service";
import { createStoreSchema } from "@/src/server/validators/store.schema";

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

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: "Invalid JSON body" },
        { status: 400 },
      );
    }

    const validation = createStoreSchema.safeParse(
      body && typeof body === "object"
        ? { ...body, tenantId: user.organizationId }
        : body,
    );
    if (!validation.success) {
      return NextResponse.json(
        {
          success: false,
          message: "Validation failed",
          errors: validation.error.flatten(),
        },
        { status: 400 },
      );
    }

    const store = await createStore(validation.data, user.organizationId);
    return NextResponse.json(
      { success: true, message: "Store created successfully", data: store },
      { status: 201 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
