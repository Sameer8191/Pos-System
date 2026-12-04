import { NextRequest, NextResponse } from "next/server";

import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import {
  createUser,
  getUsersByTenantId,
} from "@/src/server/services/user.service";
import { createUserSchema } from "@/src/server/validators/user.schema";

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

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, message: "Invalid JSON body" },
        { status: 400 },
      );
    }

    const validation = createUserSchema.safeParse(body);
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

    const createdUser = await createUser(validation.data, user.organizationId);
    return NextResponse.json(
      { success: true, message: "User created successfully", data: createdUser },
      { status: 201 },
    );
  } catch (error) {
    return errorHandler(error);
  }
};
