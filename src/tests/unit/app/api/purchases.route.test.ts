import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/server/auth/guard", () => ({ requirePermission: vi.fn(), requireStorePermission: vi.fn() }));
vi.mock("@/src/server/middleware/csrf", () => ({ assertSafeOrigin: vi.fn() }));
vi.mock("@/src/server/services/inventory/purchase.service", () => ({ createPurchase: vi.fn(), listPurchases: vi.fn(), getPurchase: vi.fn(), updatePurchase: vi.fn() }));

import { NextRequest } from "next/server";
import { requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { createPurchase, listPurchases, getPurchase, updatePurchase } from "@/src/server/services/inventory/purchase.service";
import { GET, POST } from "@/src/app/api/purchases/route";
import { GET as getById, PATCH } from "@/src/app/api/purchases/[id]/route";

const user = { organizationId: "tenant123", userId: "user123" };
const request = (url: string, method = "GET", body?: unknown) => new NextRequest(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });

describe("purchase routes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requirePermission).mockResolvedValue(user as never);
    vi.mocked(requireStorePermission).mockResolvedValue(user as never);
    vi.mocked(listPurchases).mockResolvedValue([] as never);
  });

  it("lists purchases after validating filters and authorizing the store", async () => {
    const response = await GET(request("https://pos.test/api/purchases?storeId=store123"));
    expect(response.status).toBe(200);
    expect(requireStorePermission).toHaveBeenCalledWith("store123", "inventory:manage");
    expect(listPurchases).toHaveBeenCalledWith("tenant123", expect.objectContaining({ storeId: "store123" }));
  });

  it("rejects an invalid purchase query", async () => {
    expect((await GET(request("https://pos.test/api/purchases?page=0"))).status).toBe(400);
    expect(listPurchases).not.toHaveBeenCalled();
  });

  it("creates a purchase from a valid body", async () => {
    vi.mocked(createPurchase).mockResolvedValue({ id: "purchase123" } as never);
    const response = await POST(request("https://pos.test/api/purchases", "POST", { clientId: "purchase-client-123", storeId: "store123", items: [{ productId: "product123", quantity: "1", unitCost: 100 }] }));
    expect(response.status).toBe(201);
    expect(createPurchase).toHaveBeenCalledWith(expect.objectContaining({ storeId: "store123" }), "tenant123", "user123");
  });

  it("reads and updates a purchase scoped to an authorized store", async () => {
    vi.mocked(getPurchase).mockResolvedValue({ id: "purchase123" } as never);
    const response = await getById(request("https://pos.test/api/purchases/purchase123?storeId=store123"), { params: Promise.resolve({ id: "purchase123" }) });
    expect(response.status).toBe(200);
    expect(getPurchase).toHaveBeenCalledWith("purchase123", "tenant123", "store123");

    vi.mocked(updatePurchase).mockResolvedValue({ id: "purchase123" } as never);
    const updated = await PATCH(request("https://pos.test/api/purchases/purchase123?storeId=store123", "PATCH", { notes: "checked" }), { params: Promise.resolve({ id: "purchase123" }) });
    expect(updated.status).toBe(200);
    expect(updatePurchase).toHaveBeenCalledWith("purchase123", "tenant123", "store123", { notes: "checked" });
  });
});
