import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { z } from "zod";
import { withValidation } from "../../../../server/middleware/with-validation";

describe("withValidation", () => {
  const schema = z.object({ name: z.string().trim().min(2) });

  it("passes parsed and normalized data to the handler", async () => {
    const handler = vi.fn(async (_request, data: { name: string }) =>
      Response.json({ data }),
    );
    const request = new NextRequest("https://pos.example/api", {
      method: "POST",
      body: JSON.stringify({ name: "  Sam " }),
      headers: { "content-type": "application/json" },
    });

    const response = await withValidation(schema, handler)(request);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ data: { name: "Sam" } });
    expect(handler).toHaveBeenCalledOnce();
  });

  it("returns 400 for malformed JSON or schema-invalid data", async () => {
    const handler = vi.fn();
    const invalidJson = new NextRequest("https://pos.example/api", {
      method: "POST",
      body: "{",
    });
    const invalidData = new NextRequest("https://pos.example/api", {
      method: "POST",
      body: JSON.stringify({ name: "x" }),
    });

    const invalidJsonResponse = await withValidation(schema, handler)(invalidJson);
    expect(invalidJsonResponse.status).toBe(400);
    await expect(invalidJsonResponse.json()).resolves.toMatchObject({
      message: "Invalid JSON body",
    });

    const invalidDataResponse = await withValidation(schema, handler)(invalidData);
    expect(invalidDataResponse.status).toBe(400);
    await expect(invalidDataResponse.json()).resolves.toMatchObject({
      message: "Validation failed",
    });
    expect(handler).not.toHaveBeenCalled();
  });
});
