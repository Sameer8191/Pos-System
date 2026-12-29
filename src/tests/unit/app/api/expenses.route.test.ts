import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/src/server/auth/guard", () => ({ requireStorePermission: vi.fn() }));
vi.mock("@/src/server/middleware/csrf", () => ({ assertSafeOrigin: vi.fn() }));
vi.mock("@/src/server/services/operations/expense.service", () => ({ createExpense: vi.fn(), getExpenses: vi.fn(), getExpense: vi.fn(), updateExpense: vi.fn(), deleteExpense: vi.fn() }));

import { NextRequest } from "next/server";
import { requireStorePermission } from "@/src/server/auth/guard";
import { createExpense, getExpenses, getExpense, updateExpense, deleteExpense } from "@/src/server/services/operations/expense.service";
import { GET, POST } from "@/src/app/api/expenses/route";
import { DELETE, GET as getById, PATCH } from "@/src/app/api/expenses/[id]/route";

const user = { organizationId: "tenant123", userId: "user123" };
const req = (url: string, method = "GET", body?: unknown) => new NextRequest(url, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });
const ctx = { params: Promise.resolve({ id: "expense123" }) };

describe("expense routes", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(requireStorePermission).mockResolvedValue(user as never);
  });

  it("lists expenses with a validated store and filter", async () => {
    vi.mocked(getExpenses).mockResolvedValue({ items: [] } as never);
    const response = await GET(req("https://pos.test/api/expenses?storeId=store123&page=2"));
    expect(response.status).toBe(200);
    expect(getExpenses).toHaveBeenCalledWith("store123", "tenant123", expect.objectContaining({ page: 2 }));
  });

  it("rejects invalid query and expense body", async () => {
    expect((await GET(req("https://pos.test/api/expenses?page=0&storeId=store123"))).status).toBe(400);
    expect((await POST(req("https://pos.test/api/expenses?storeId=store123", "POST", {}))).status).toBe(400);
    expect(createExpense).not.toHaveBeenCalled();
  });

  it("creates an expense and supports scoped read, update, and delete", async () => {
    vi.mocked(createExpense).mockResolvedValue({ id: "expense123" } as never);
    const created = await POST(req("https://pos.test/api/expenses?storeId=store123", "POST", { clientRef: "expense-client-123", category: "Travel", description: "Taxi", amount: 2500 }));
    expect(created.status).toBe(201);
    expect(createExpense).toHaveBeenCalledWith(expect.objectContaining({ amount: 2500 }), "tenant123", "store123", "user123");

    vi.mocked(getExpense).mockResolvedValue({ id: "expense123" } as never);
    expect((await getById(req("https://pos.test/api/expenses/expense123?storeId=store123"), ctx)).status).toBe(200);
    vi.mocked(updateExpense).mockResolvedValue({ id: "expense123" } as never);
    expect((await PATCH(req("https://pos.test/api/expenses/expense123?storeId=store123", "PATCH", { notes: "receipt saved" }), ctx)).status).toBe(200);
    vi.mocked(deleteExpense).mockResolvedValue({ id: "expense123" } as never);
    expect((await DELETE(req("https://pos.test/api/expenses/expense123?storeId=store123", "DELETE"), ctx)).status).toBe(200);
  });
});
