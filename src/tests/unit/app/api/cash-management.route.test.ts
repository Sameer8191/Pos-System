import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/server/auth/guard", () => ({ requirePermission: vi.fn(), requireStorePermission: vi.fn() }));
vi.mock("@/src/server/middleware/csrf", () => ({ assertSafeOrigin: vi.fn() }));
vi.mock("@/src/server/services/operations/cash-management.service", () => ({ listCashTransactions: vi.fn(), recordCashMovement: vi.fn() }));

import { NextRequest } from "next/server";
import { requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { listCashTransactions, recordCashMovement } from "@/src/server/services/operations/cash-management.service";
import { GET, POST } from "@/src/app/api/cash-management/route";

describe("/api/cash-management", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requirePermission).mockResolvedValue({ organizationId: "tenant123" } as never);
    vi.mocked(requireStorePermission).mockResolvedValue({ organizationId: "tenant123", userId: "user123" } as never);
  });

  it("validates and lists transactions for a store", async () => {
    vi.mocked(listCashTransactions).mockResolvedValue([] as never);
    const response = await GET(new NextRequest("https://pos.test/api/cash-management?storeId=store123"));
    expect(response.status).toBe(200);
    expect(requireStorePermission).toHaveBeenCalledWith("store123", "sales:read");
  });

  it("rejects invalid filters and invalid movement bodies", async () => {
    expect((await GET(new NextRequest("https://pos.test/api/cash-management?page=0"))).status).toBe(400);
    const response = await POST(new NextRequest("https://pos.test/api/cash-management", { method: "POST", body: JSON.stringify({ storeId: "bad" }) }));
    expect(response.status).toBe(400);
    expect(recordCashMovement).not.toHaveBeenCalled();
  });

  it("records a validated cash movement", async () => {
    vi.mocked(recordCashMovement).mockResolvedValue({ id: "cash123" } as never);
    const response = await POST(new NextRequest("https://pos.test/api/cash-management", { method: "POST", body: JSON.stringify({ storeId: "store123", clientRef: "reference123", direction: "IN", amount: 250, method: "CASH" }) }));
    expect(response.status).toBe(201);
    expect(recordCashMovement).toHaveBeenCalledWith(expect.objectContaining({ amount: 250 }), "tenant123", "user123");
  });
});
