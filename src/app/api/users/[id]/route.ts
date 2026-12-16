import { NextRequest, NextResponse } from "next/server";

import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  deleteUser,
  getUserById,
  updateUser,
} from "@/src/server/services/core/user.service";
import { updateUserSchema } from "@/src/server/validators/core/user.schema";
import { parseCuid2Param, parseJsonBody } from "@/src/server/utils/request";

type RouteContext = { params: Promise<{ id: string }> };

export const GET = async (_request: NextRequest, { params }: RouteContext) => {
  try {
    const user = await requirePermission("users:manage");
    const { id } = await params;
    const parsedId = parseCuid2Param(id, "user ID");
    if (!parsedId.ok) return parsedId.response;
    const result = await getUserById(parsedId.data, user.organizationId);

    return NextResponse.json({ success: true, data: result }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};

export const PATCH = async (request: NextRequest, { params }: RouteContext) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("users:manage");
    const { id } = await params;
    const parsedId = parseCuid2Param(id, "user ID");
    if (!parsedId.ok) return parsedId.response;

    const parsed = await parseJsonBody(request, updateUserSchema);
    if (!parsed.ok) return parsed.response;

    const result = await updateUser(parsedId.data, user.organizationId, parsed.data, user.tenantRole);
    return NextResponse.json(
      { success: true, message: "User updated successfully", data: result },
      { status: 200 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};

export const DELETE = async (request: NextRequest, { params }: RouteContext) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("users:manage");
    const { id } = await params;
    const parsedId = parseCuid2Param(id, "user ID");
    if (!parsedId.ok) return parsedId.response;
    const result = await deleteUser(parsedId.data, user.organizationId, user.tenantRole);

    return NextResponse.json(
      { success: true, message: result.message },
      { status: 200 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
