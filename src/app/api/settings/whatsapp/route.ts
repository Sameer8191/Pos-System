import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requirePermission } from "@/src/server/auth/guard";
import { assertSafeOrigin } from "@/src/server/middleware/csrf";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { parseJsonBody } from "@/src/server/utils/request";
import { saveTenantWhatsAppConfig, tenantWhatsAppConfigStatus } from "@/src/server/integrations/notifications/whatsapp-config";

const schema = z.strictObject({ accessToken: z.string().min(20).max(4096), phoneNumberId: z.string().min(1).max(100), templateName: z.string().min(1).max(512), templateLanguage: z.string().default("en"), apiVersion: z.string().regex(/^v\d+\.\d+$/).default("v27.0") });
export const GET = async () => {
  try { const user = await requirePermission("settings:manage"); return NextResponse.json({ success: true, data: await tenantWhatsAppConfigStatus(user.organizationId) }); }
  catch (error) { return errorHandler(error); }
};
export const PUT = async (request: NextRequest) => {
  try {
    assertSafeOrigin(request);
    const user = await requirePermission("settings:manage");
    const parsed = await parseJsonBody(request, schema);
    if (!parsed.ok) return parsed.response;
    await saveTenantWhatsAppConfig(user.organizationId, parsed.data);
    return NextResponse.json({ success: true, message: "WhatsApp receipt settings saved" });
  } catch (error) { return errorHandler(error); }
};
