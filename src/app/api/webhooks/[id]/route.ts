import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { parseJsonBody } from "@/src/server/utils/request";
import { updateWebhookEndpointSchema } from "@/src/server/validators/webhook.schema";
import { deleteWebhookEndpoint, updateWebhookEndpoint } from "@/src/server/services/webhooks/webhook.service";

type Context = { params: Promise<{ id: string }> };

export const PATCH = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const { id } = await params;
    const parsed = await parseJsonBody(request, updateWebhookEndpointSchema);
    if (!parsed.ok) return parsed.response;
    const endpoint = await updateWebhookEndpoint(user.organizationId, id, parsed.data);
    if (!endpoint) return NextResponse.json({ success: false, message: "Webhook endpoint not found" }, { status: 404 });
    return NextResponse.json({ success: true, data: endpoint });
  } catch (error) { return errorHandler(error); }
};

export const DELETE = async (request: NextRequest, { params }: Context) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const { id } = await params;
    const deleted = await deleteWebhookEndpoint(user.organizationId, id);
    if (!deleted) return NextResponse.json({ success: false, message: "Webhook endpoint not found" }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) { return errorHandler(error); }
};
