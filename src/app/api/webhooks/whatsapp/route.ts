import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/src/server/prisma/db";

export const GET = (request: NextRequest) => {
  const url = request.nextUrl;
  const token = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (url.searchParams.get("hub.mode") !== "subscribe" || !token || url.searchParams.get("hub.verify_token") !== token) return new NextResponse("Forbidden", { status: 403 });
  return new NextResponse(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
};

export const POST = async (request: NextRequest) => {
  const secret = process.env.WHATSAPP_APP_SECRET;
  const signature = request.headers.get("x-hub-signature-256");
  if (!secret || !signature?.startsWith("sha256=")) return new NextResponse("Unauthorized", { status: 401 });
  const raw = await request.text();
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`);
  const supplied = Buffer.from(signature);
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return new NextResponse("Unauthorized", { status: 401 });
  try {
    const payload = JSON.parse(raw) as { entry?: { changes?: { value?: { statuses?: { id?: string; status?: string; timestamp?: string; errors?: { message?: string }[] }[] } }[] }[] };
    for (const entry of payload.entry ?? []) for (const change of entry.changes ?? []) for (const status of change.value?.statuses ?? []) {
      if (!status.id || !["sent", "delivered", "failed", "read"].includes(status.status ?? "")) continue;
      const row = await db.orm.public.ReceiptChannelDelivery.where({ channel: "WHATSAPP", providerMessageId: status.id }).first();
      if (!row) continue;
      const stamp = status.timestamp ? new Date(Number(status.timestamp) * 1000) : new Date();
      const update = status.status === "failed"
        ? { status: "FAILED" as const, failedAt: stamp, lastError: status.errors?.[0]?.message?.slice(0, 500) ?? "Meta delivery failed" }
        : status.status === "delivered" || status.status === "read"
          ? { status: "DELIVERED" as const, deliveredAt: stamp, lastError: null }
          : { status: "SENT" as const };
      if ((row.status === "DELIVERED" || row.status === "SENT") && update.status === "FAILED") continue;
      if (row.status === "DELIVERED" && update.status === "SENT") continue;
      await db.orm.public.ReceiptChannelDelivery.whereUnique({ id: row.id, tenantId: row.tenantId }).update(update);
    }
    return NextResponse.json({ success: true });
  } catch { return NextResponse.json({ success: false }, { status: 400 }); }
};
