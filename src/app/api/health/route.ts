import { db } from "@/src/server/prisma/db";
import { NextResponse } from "next/server";
import { logger } from "@/src/server/utils/logger";
import { checkRedisHealth } from "@/src/server/redis/redis-health";

export async function GET() {
  const [database, redis] = await Promise.all([
    (async () => {
      try {
        const healthQuery = db.raw.sql`
          SELECT 1 AS ok
        `
          .returnsRow({ ok: "pg/int4@1" })
          .build();

        await db.query(healthQuery);
        return "connected" as const;
      } catch (error) {
        logger.error({ err: error }, "Database health check failed");
        return "disconnected" as const;
      }
    })(),
    checkRedisHealth().then((result) => result.status),
  ]);
  const healthy = database === "connected" && redis === "healthy";
  return NextResponse.json(
    {
      success: healthy,
      message: healthy ? "Service is healthy" : "Service is unhealthy",
      data: {
        api: "healthy",
        database,
        redis,
        application: healthy ? "healthy" : "unhealthy",
      },
    },
    { status: healthy ? 200 : 503 },
  );
}
