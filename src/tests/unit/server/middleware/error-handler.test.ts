import { afterEach, describe, expect, it, vi } from "vitest";
import { errorHandler } from "../../../../server/middleware/error-handler";
import AppError from "../../../../server/utils/error";
import { logger } from "../../../../server/utils/logger";
import { z } from "zod";

describe("errorHandler", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns operational errors with their status and message", async () => {
    const response = errorHandler(new AppError("Not found", 404));

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      success: false,
      message: "Not found",
      status: "fail",
    });
  });

  it("logs unknown errors and hides their details from the response", async () => {
    const error = new Error("database credentials leaked");
    const log = vi.spyOn(logger, "error").mockImplementation(() => logger);
    const response = errorHandler(error);

    expect(log).toHaveBeenCalledWith({ err: error }, "Unhandled API error");
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      success: false,
      message: "Internal Server Error",
    });
  });

  it("returns Zod validation errors as bad requests", async () => {
    const result = z.cuid2().safeParse("not-a-cuid");
    if (result.success) throw new Error("Expected invalid input");
    const response = errorHandler(result.error);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      message: "Invalid request",
      errors: [{ path: "", message: expect.any(String) }],
    });
  });
});
