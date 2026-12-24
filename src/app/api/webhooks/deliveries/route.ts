import { NextResponse } from "next/server";
import { requirePermission } from "@/src/server/auth/guard";
import { db } from "@/src/server/prisma/db";
import { errorHandler } from "@/src/server/middleware/error-handler";

export const GET = async () => {
  try {
    const user = await requirePermission("settings:manage");
    const deliveries = (await db.orm.public.WebhookDelivery.where({ tenantId: user.organizationId })
      .orderBy((delivery) => delivery.createdAt.desc()).all()).slice(0, 100);
    return NextResponse.json({ success: true, data: deliveries });
  } catch (error) { return errorHandler(error); }
};
