
import { describe, it, expect, vi, afterEach } from "vitest";
import { Logger, logger } from "../../../../server/utils/logger";

describe("Logger", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("writes messages through structured log levels", () => {
    const info = vi.spyOn(logger, "info").mockImplementation(() => logger);
    const warn = vi.spyOn(logger, "warn").mockImplementation(() => logger);
    const error = vi.spyOn(logger, "error").mockImplementation(() => logger);
    const debug = vi.spyOn(logger, "debug").mockImplementation(() => logger);

    Logger.info("ready");
    Logger.warn("careful");
    Logger.error("failed");
    Logger.debug("details");

    expect(info).toHaveBeenCalledWith("ready");
    expect(warn).toHaveBeenCalledWith("careful");
    expect(error).toHaveBeenCalledWith({ value: "failed" }, "Application error");
    expect(debug).toHaveBeenCalledWith("details");
  });

  it("logs an Error stack and converts non-Error values to text", () => {
    const errorSpy = vi.spyOn(logger, "error").mockImplementation(() => logger);

    const error = new Error("broken");

    Logger.error(error);
    Logger.error(42);

    expect(errorSpy).toHaveBeenNthCalledWith(1, { err: error }, "broken");
    expect(errorSpy).toHaveBeenNthCalledWith(2, { value: 42 }, "Application error");
  });
});
