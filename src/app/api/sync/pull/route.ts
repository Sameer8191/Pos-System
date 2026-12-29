import { NextRequest, NextResponse } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { hasStorePermission } from "@/src/server/auth/rbac";
import { errorHandler } from "@/src/server/middleware/error-handler";
import { routeRateLimiting } from "@/src/server/middleware/rate-limit";
import { db } from "@/src/server/prisma/db";

const PAGE_SIZE = 100;
// Changes can commit after their transaction-start timestamp has passed the
// client's cursor. Re-read a short window; client application is idempotent.
const CURSOR_OVERLAP_MS = 2 * 60 * 1000;
type Cursor = { createdAt: string; id: string };

function decodeCursor(value: string | null): Cursor | null {
  if (!value) return null;
  if (value.length > 512) return null;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
    if (typeof parsed !== "object" || parsed === null) return null;
    const cursor = parsed as Record<string, unknown>;
    if (typeof cursor.createdAt !== "string" || typeof cursor.id !== "string" ||
        cursor.id.length < 1 || cursor.id.length > 100 || Number.isNaN(Date.parse(cursor.createdAt))) return null;
    return { createdAt: cursor.createdAt, id: cursor.id };
  } catch { return null; }
}

export async function GET(request: NextRequest) {
  try {
    const limited = await routeRateLimiting(request);
    if (limited) return limited;
    const storeId = request.nextUrl.searchParams.get("storeId");
    if (!storeId) return NextResponse.json({ success: false, message: "storeId is required" }, { status: 400 });
    const user = await requireStorePermission(storeId, "sales:read");
    const encodedCursor = request.nextUrl.searchParams.get("cursor");
    const cursor = decodeCursor(encodedCursor);
    if (encodedCursor && !cursor) return NextResponse.json({ success: false, message: "Invalid sync cursor" }, { status: 400 });

    let canReadInventory = user.tenantRole === "OWNER" || user.tenantRole === "ADMIN";
    if (!canReadInventory) {
      const assignment = await db.orm.public.UserStore.where({ tenantId: user.organizationId, userId: user.userId, storeId }).first();
      canReadInventory = !!assignment && hasStorePermission(assignment.role, "inventory:manage");
    }

    const base = db.orm.public.SyncChange.where({ tenantId: user.organizationId, storeId });
    const sort = (query: typeof base) => query
      .orderBy([(change) => change.createdAt.asc(), (change) => change.id.asc()])
      .limit(PAGE_SIZE + 1);
    let rows;
    let hasMore: boolean;
    let cursorLast: { createdAt: Date; id: string } | undefined;
    if (!cursor) {
      rows = await sort(base).all();
      hasMore = rows.length > PAGE_SIZE;
      cursorLast = rows[Math.min(rows.length, PAGE_SIZE) - 1];
    } else {
      const overlapStart = new Date(new Date(cursor.createdAt).getTime() - CURSOR_OVERLAP_MS);
      const overlapRows = await base.where((change) => change.createdAt.gte(overlapStart))
        .orderBy([(change) => change.createdAt.asc(), (change) => change.id.asc()]).all();
      const cursorTime = Date.parse(cursor.createdAt);
      const lateRows = overlapRows.filter((change) => change.createdAt.getTime() < cursorTime ||
        (change.createdAt.getTime() === cursorTime && change.id.localeCompare(cursor.id) <= 0));
      const forwardRows = overlapRows.filter((change) => change.createdAt.getTime() > cursorTime ||
        (change.createdAt.getTime() === cursorTime && change.id.localeCompare(cursor.id) > 0));
      const forwardPage = forwardRows.slice(0, PAGE_SIZE + 1);
      rows = [...lateRows, ...forwardPage];
      hasMore = forwardRows.length > PAGE_SIZE;
      cursorLast = forwardRows[Math.min(forwardRows.length, PAGE_SIZE) - 1];
    }

    // Cursor advances over invisible inventory records too, so restricted
    // roles don't get stuck replaying rows they cannot read.
    const page = cursor ? rows : rows.slice(0, PAGE_SIZE);
    const visible = canReadInventory ? page : page.filter((change) => change.entityType !== "INVENTORY");
    const last = cursorLast;
    const priorDate = cursor ? Date.parse(cursor.createdAt) : Number.NEGATIVE_INFINITY;
    const nextCursor = last && (last.createdAt.getTime() > priorDate ||
      (last.createdAt.getTime() === priorDate && last.id.localeCompare(cursor?.id ?? "") > 0))
      ? Buffer.from(JSON.stringify({ createdAt: last!.createdAt.toISOString(), id: last!.id })).toString("base64url")
      : encodedCursor;
    return NextResponse.json({
      success: true,
      data: {
        changes: visible.map((change) => ({
          id: change.id,
          entityType: change.entityType,
          entityId: change.entityId,
          operation: change.operation,
          payload: change.payload,
          createdAt: change.createdAt.toISOString(),
        })),
        nextCursor,
        hasMore,
      },
    });
  } catch (error) { return errorHandler(error); }
}
