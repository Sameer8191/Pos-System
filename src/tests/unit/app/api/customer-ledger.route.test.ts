import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/server/auth/guard", () => ({ requirePermission: vi.fn(), requireStorePermission: vi.fn() }));
vi.mock("@/src/server/middleware/csrf", () => ({ assertSafeOrigin: vi.fn() }));
vi.mock("@/src/server/services/sales/customer-ledger.service", () => ({ listCustomerLedger: vi.fn(), recordCustomerPayment: vi.fn() }));

import { NextRequest } from "next/server";
import { requirePermission, requireStorePermission } from "@/src/server/auth/guard";
import { listCustomerLedger, recordCustomerPayment } from "@/src/server/services/sales/customer-ledger.service";
import { GET, POST } from "@/src/app/api/customer-ledger/route";

describe("/api/customer-ledger", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requirePermission).mockResolvedValue({ organizationId: "tenant123" } as never);
    vi.mocked(requireStorePermission).mockResolvedValue({ organizationId: "tenant123", userId: "user123" } as never);
  });

  it("lists ledger entries after validating query parameters", async () => {
    vi.mocked(listCustomerLedger).mockResolvedValue([] as never);
    const response = await GET(new NextRequest("https://pos.test/api/customer-ledger?storeId=store123"));
    expect(response.status).toBe(200);
    expect(requireStorePermission).toHaveBeenCalledWith("store123", "sales:read");
  });

  it("rejects invalid payment data", async () => {
    const response = await POST(new NextRequest("https://pos.test/api/customer-ledger", { method: "POST", body: JSON.stringify({ storeId: "bad" }) }));
    expect(response.status).toBe(400);
    expect(recordCustomerPayment).not.toHaveBeenCalled();
  });

  it("records a validated customer payment", async () => {
    vi.mocked(recordCustomerPayment).mockResolvedValue({ id: "ledger123" } as never);
    const response = await POST(new NextRequest("https://pos.test/api/customer-ledger", { method: "POST", body: JSON.stringify({ clientRef: "reference123", storeId: "store123", customerId: "customer123", amount: 500, method: "CASH" }) }));
    expect(response.status).toBe(201);
    expect(recordCustomerPayment).toHaveBeenCalledWith(expect.objectContaining({ customerId: "customer123", amount: 500 }), "tenant123", "user123");
  });
});
