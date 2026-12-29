import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/server/prisma/db", () => ({
  db: {
    raw: { sql: vi.fn(() => ({ returnsRow: vi.fn(() => ({ build: vi.fn() })) })) },
    query: vi.fn(),
  },
}));
vi.mock("@/src/server/redis/redis-health", () => ({
  checkRedisHealth: vi.fn(async () => ({ status: "healthy" })),
}));

import { db } from "@/src/server/prisma/db";
import { GET } from "@/src/app/api/health/route";
import { logger } from "@/src/server/utils/logger";

describe("GET /api/health", () => {
  beforeEach(() => vi.resetAllMocks());

  it("reports healthy API and database when the health query succeeds", async () => {
    vi.mocked(db.query).mockResolvedValue([]);
    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      success: true,
      data: { api: "healthy", database: "connected", redis: "healthy", application: "healthy" },
    });
  });

  it("reports an unavailable database when the query fails", async () => {
    vi.mocked(db.query).mockRejectedValue(new Error("database down"));
    const log = vi.spyOn(logger, "error").mockImplementation(() => logger);
    const response = await GET();

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      data: { api: "healthy", database: "disconnected", redis: "healthy", application: "unhealthy" },
    });
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
