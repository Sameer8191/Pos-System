import { NextRequest, NextResponse } from "next/server";

import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  deactivateStore,
  getStoreById,
  updateStore,
} from "@/src/server/services/store.service";
import { updateStoreSchema } from "@/src/server/validators/store.schema";

type RouteContext = { params: Promise<{ id: string }> };

export const GET = async (_request: NextRequest, { params }: RouteContext) => {
  try {
    const user = await requirePermission("settings:manage");
    const { id } = await params;
    const store = await getStoreById(id);

    if (store.tenantId !== user.organizationId) {
      return NextResponse.json(
        { success: false, message: "Store not found" },
        { status: 404 },
      );
    }

    return NextResponse.json({ success: true, data: store }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};

export const PATCH = async (request: NextRequest, { params }: RouteContext) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const { id } = await params;

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: "Invalid JSON body" },
        { status: 400 },
      );
    }

    const validation = updateStoreSchema.safeParse(body);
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

    const store = await updateStore(validation.data, id, user.organizationId);
    return NextResponse.json(
      { success: true, message: "Store updated successfully", data: store },
      { status: 200 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};

export const DELETE = async (request: NextRequest, { params }: RouteContext) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const { id } = await params;
    const result = await deactivateStore(id, user.organizationId);

    return NextResponse.json(
      { success: true, message: "Store deactivated successfully", data: result },
      { status: 200 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
