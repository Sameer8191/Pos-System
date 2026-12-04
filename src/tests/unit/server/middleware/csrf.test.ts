import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { assertSafeOrigin } from "../../../../server/middleware/csrf";

describe("CSRF origin checks", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("allows same-origin and explicitly trusted origins", () => {
    const sameOrigin = new NextRequest("https://pos.example/api", {
      headers: { origin: "https://pos.example" },
    });
    expect(() => assertSafeOrigin(sameOrigin)).not.toThrow();

    vi.stubEnv("TRUSTED_ORIGINS", "https://admin.example");
    const trusted = new NextRequest("https://pos.example/api", {
      headers: { origin: "https://admin.example/path" },
    });
    expect(() => assertSafeOrigin(trusted)).not.toThrow();
  });

  it("rejects cross-site, malformed, and untrusted origins", () => {
    const crossSite = new NextRequest("https://pos.example/api", {
      headers: {
        origin: "https://pos.example",
        "sec-fetch-site": "cross-site",
      },
    });
    const untrusted = new NextRequest("https://pos.example/api", {
      headers: { origin: "https://attacker.example" },
    });
    const malformed = new NextRequest("https://pos.example/api", {
      headers: { origin: "not-an-origin" },
    });

    expect(() => assertSafeOrigin(crossSite)).toThrow(
      "Cross-site request rejected",
    );
    expect(() => assertSafeOrigin(untrusted)).toThrow(
      "Cross-site request rejected",
    );
    expect(() => assertSafeOrigin(malformed)).toThrow("Invalid request origin");
  });

  it("requires an origin in production but allows missing origins in development", () => {
    const request = new NextRequest("https://pos.example/api");
    vi.stubEnv("NODE_ENV", "development");
    expect(() => assertSafeOrigin(request)).not.toThrow();

    vi.stubEnv("NODE_ENV", "production");
    expect(() => assertSafeOrigin(request)).toThrow("Invalid request origin");
  });
});
