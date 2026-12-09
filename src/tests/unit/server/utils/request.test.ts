import { describe, expect, it } from "vitest";
import { parseCuid2Param } from "../../../../server/utils/request";

describe("parseCuid2Param", () => {
  it("returns valid CUID2 values", () => {
    expect(parseCuid2Param("tz4a98xxat96iws9zmbrgj3a", "store ID")).toEqual({
      ok: true,
      data: "tz4a98xxat96iws9zmbrgj3a",
    });
  });

  it("returns a 400 response for invalid IDs", async () => {
    const result = parseCuid2Param("not-an-id", "store ID");

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(400);
      await expect(result.response.json()).resolves.toEqual({
        success: false,
        message: "Invalid store ID",
      });
    }
  });
});
