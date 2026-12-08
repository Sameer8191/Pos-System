import { describe, expect, it } from "vitest";
import { fromMilli, paiseForQuantity, toMilli } from "../../../../server/utils/decimal";

describe("decimal quantity arithmetic", () => {
  it("preserves milli-unit precision and rounds line prices to paise", () => {
    expect(toMilli("1.234")).toBe(1234n);
    expect(fromMilli(1234n)).toBe("1.234");
    expect(paiseForQuantity(125, "1.004")).toBe(126n);
  });
});
