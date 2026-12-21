import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import AppError from "@/src/server/utils/error";
import {
  getUserById,
  getUserStores,
  updateUserStores,
} from "@/src/server/services/core/user.service";
import { updateUserStoresSchema } from "@/src/server/validators/core/user.schema";
import { parseCuid2Param, parseJsonBody } from "@/src/server/utils/request";

type Context = { params: Promise<{ id: string }> };

export async function GET(_request: NextRequest, { params }: Context) {
  try {
    const actor = await requirePermission("users:manage");
    const { id } = await params;
    const valid = parseCuid2Param(id, "user ID");
    if (!valid.ok) return valid.response;
    const data = await getUserStores(valid.data, actor.organizationId);
    return NextResponse.json({ success: true, data });
  } catch (error) { return errorHandler(error); }
}

export async function PUT(request: NextRequest, { params }: Context) {
  try {
    assertSafeOrigin(request);
    const actor = await requirePermission("users:manage");
    const { id } = await params;
    const valid = parseCuid2Param(id, "user ID");
    if (!valid.ok) return valid.response;
    const parsed = await parseJsonBody(request, updateUserStoresSchema);
    if (!parsed.ok) return parsed.response;

    const target = await getUserById(valid.data, actor.organizationId);
    if (target.tenantRole === "OWNER" && actor.tenantRole !== "OWNER") {
      throw new AppError("Only an OWNER can manage OWNER accounts", 403);
    }

    const data = await updateUserStores(valid.data, actor.organizationId, parsed.data);
    return NextResponse.json({ success: true, message: "User store assignments updated", data });
  } catch (error) { return errorHandler(error); }
}
