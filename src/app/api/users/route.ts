import { NextRequest, NextResponse } from "next/server";

import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  createUser,
  getUsersByTenantId,
} from "@/src/server/services/core/user.service";
import { createUserSchema } from "@/src/server/validators/core/user.schema";
import { parseJsonBody } from "@/src/server/utils/request";

export const GET = async () => {
  try {
    const user = await requirePermission("users:manage");
    const users = await getUsersByTenantId(user.organizationId);

    return NextResponse.json({ success: true, data: users }, { status: 200 });
  } catch (error) {
    return errorHandler(error);
  }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("users:manage");

    const parsed = await parseJsonBody(request, createUserSchema);
    if (!parsed.ok) return parsed.response;

    const createdUser = await createUser(parsed.data, user.organizationId, user.tenantRole);
    return NextResponse.json(
      { success: true, message: "User created successfully", data: createdUser },
      { status: 201 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
