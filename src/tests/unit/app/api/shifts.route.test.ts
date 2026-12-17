import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/server/auth/guard", () => ({ requireAuth: vi.fn(), requirePermission: vi.fn(), requireStorePermission: vi.fn() }));
vi.mock("@/src/server/middleware/csrf", () => ({ assertSafeOrigin: vi.fn() }));
vi.mock("@/src/server/services/operations/shift.service", () => ({ listShifts: vi.fn(), openShift: vi.fn(), getShift: vi.fn(), closeShift: vi.fn() }));

import { NextRequest } from "next/server";
import { requireAuth, requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { listShifts, openShift, getShift, closeShift } from "@/src/server/services/operations/shift.service";
import { GET, POST } from "@/src/app/api/shifts/route";
import { POST as close } from "@/src/app/api/shifts/[id]/close/route";

const user = { organizationId: "tenant123", userId: "user123" };

describe("shift routes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requireAuth).mockResolvedValue(user as never);
    vi.mocked(requirePermission).mockResolvedValue(user as never);
    vi.mocked(requireStorePermission).mockResolvedValue(user as never);
  });

  it("lists shifts using validated filters and store authorization", async () => {
    vi.mocked(listShifts).mockResolvedValue([] as never);
    const response = await GET(new NextRequest("https://pos.test/api/shifts?storeId=store123"));
    expect(response.status).toBe(200);
    expect(requireStorePermission).toHaveBeenCalledWith("store123", "sales:read");
  });

  it("rejects invalid filters and opening data", async () => {
    expect((await GET(new NextRequest("https://pos.test/api/shifts?page=0"))).status).toBe(400);
    const response = await POST(new NextRequest("https://pos.test/api/shifts", { method: "POST", body: JSON.stringify({ storeId: "bad" }) }));
    expect(response.status).toBe(400);
    expect(openShift).not.toHaveBeenCalled();
  });

  it("opens and closes shifts for an authorized store", async () => {
    vi.mocked(openShift).mockResolvedValue({ id: "shift123" } as never);
    const opened = await POST(new NextRequest("https://pos.test/api/shifts", { method: "POST", body: JSON.stringify({ storeId: "store123", openingCash: 1000 }) }));
    expect(opened.status).toBe(201);
    expect(openShift).toHaveBeenCalledWith(expect.objectContaining({ storeId: "store123" }), "tenant123", "user123");

    vi.mocked(getShift).mockResolvedValue({ id: "shift123", storeId: "store123" } as never);
    vi.mocked(closeShift).mockResolvedValue({ id: "shift123", status: "CLOSED" } as never);
    const closed = await close(new NextRequest("https://pos.test/api/shifts/shift123/close", { method: "POST", body: JSON.stringify({ closingCash: 1200 }) }), { params: Promise.resolve({ id: "shift123" }) });
    expect(closed.status).toBe(200);
    expect(getShift).toHaveBeenCalledWith("shift123", "tenant123");
    expect(closeShift).toHaveBeenCalledWith("shift123", "tenant123", "user123", { closingCash: 1200 });
  });
});
