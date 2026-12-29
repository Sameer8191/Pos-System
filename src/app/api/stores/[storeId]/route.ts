import { NextRequest, NextResponse } from "next/server";

import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  deactivateStore,
  getStoreById,
  reactivateStore,
  updateStore,
} from "@/src/server/services/core/store.service";
import { updateStoreSchema } from "@/src/server/validators/core/store.schema";
import { parseCuid2Param, parseJsonBody } from "@/src/server/utils/request";

type RouteContext = { params: Promise<{ storeId: string }> };

export const GET = async (_request: NextRequest, { params }: RouteContext) => {
  try {
    const user = await requirePermission("settings:manage");
    const { storeId: id } = await params;
    const parsedId = parseCuid2Param(id, "store ID");
    if (!parsedId.ok) return parsedId.response;
    const store = await getStoreById(parsedId.data, user.organizationId);

    return NextResponse.json({ success: true, data: store }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};

export const PATCH = async (request: NextRequest, { params }: RouteContext) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const { storeId: id } = await params;
    const parsedId = parseCuid2Param(id, "store ID");
    if (!parsedId.ok) return parsedId.response;

    const parsed = await parseJsonBody(request, updateStoreSchema);
    if (!parsed.ok) return parsed.response;
    const store = await updateStore(parsed.data, parsedId.data, user.organizationId);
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
    const { storeId: id } = await params;
    const parsedId = parseCuid2Param(id, "store ID");
    if (!parsedId.ok) return parsedId.response;
    const result = await deactivateStore(parsedId.data, user.organizationId);

    return NextResponse.json(
      { success: true, message: "Store deactivated successfully", data: result },
      { status: 200 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};

export const POST = async (request: NextRequest, { params }: RouteContext) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const { storeId: id } = await params;
    const parsedId = parseCuid2Param(id, "store ID");
    if (!parsedId.ok) return parsedId.response;
    const store = await reactivateStore(parsedId.data, user.organizationId);
    return NextResponse.json({ success: true, message: "Store reactivated successfully", data: store });
  } catch (error) {
    return errorHandler(error);
  }
};
