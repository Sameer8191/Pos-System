import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { parseJsonBody } from "@/src/server/utils/request";
import { createWebhookEndpointSchema } from "@/src/server/validators/webhook.schema";
import { createWebhookEndpoint, listWebhookEndpoints } from "@/src/server/services/webhooks/webhook.service";

export const GET = async () => {
  try {
    const user = await requirePermission("settings:manage");
    return NextResponse.json({ success: true, data: await listWebhookEndpoints(user.organizationId) });
  } catch (error) { return errorHandler(error); }
};

export const POST = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const parsed = await parseJsonBody(request, createWebhookEndpointSchema);
    if (!parsed.ok) return parsed.response;
    const endpoint = await createWebhookEndpoint(user.organizationId, parsed.data);
    return NextResponse.json({ success: true, data: endpoint }, { status: 201 });
  } catch (error) { return errorHandler(error); }
};
