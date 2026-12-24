import { describe, expect, it } from "vitest";
import { normalizeIndianMobile } from "../../../../server/integrations/notifications/phone";

describe("Indian mobile normalization", () => {
  it.each([
    ["9876543210", "919876543210"],
    ["+91 98765 43210", "919876543210"],
    ["09876543210", "919876543210"],
  ])("normalizes %s", (input, expected) => {
    expect(normalizeIndianMobile(input)).toBe(expected);
  });

  it("rejects invalid or non-Indian mobile numbers", () => {
    expect(() => normalizeIndianMobile("12345")).toThrow();
    expect(() => normalizeIndianMobile("+1 202 555 0100")).toThrow();
  });
});
