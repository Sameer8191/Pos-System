import { describe, expect, it, vi } from "vitest";
import {
  capitalize,
  capitalizeWords,
  isEmpty,
  normalizeString,
  omit,
  pick,
  sleep,
  slugify,
  truncate,
} from "../../../../server/lib/utils";

describe("general utilities", () => {
  it("capitalizes words and creates normalized slugs", () => {
    expect(capitalize("hello")).toBe("Hello");
    expect(capitalizeWords("hello  world")).toBe("Hello  World");
    expect(slugify("  Fresh & New  Product! ")).toBe("fresh-new-product");
    expect(normalizeString("  Hello   WORLD  ")).toBe("hello world");
  });

  it("recognizes empty nullable values, strings, arrays, and plain objects", () => {
    expect(isEmpty(null)).toBe(true);
    expect(isEmpty(undefined)).toBe(true);
    expect(isEmpty(" \t")).toBe(true);
    expect(isEmpty([])).toBe(true);
    expect(isEmpty({})).toBe(true);
    expect(isEmpty("value")).toBe(false);
    expect(isEmpty([undefined])).toBe(false);
    expect(isEmpty(new Date(0))).toBe(false);
  });

  it("truncates to the requested length and handles small or negative limits", () => {
    expect(truncate("abcdefgh", 6)).toBe("abc...");
    expect(truncate("abc", 6)).toBe("abc");
    expect(truncate("abc", 2)).toBe("ab");
    expect(truncate("abc", -1)).toBe("");
  });

  it("picks and omits only the requested own properties", () => {
    const source = { id: 1, name: "Tea", active: true };
    expect(pick(source, ["id", "name"])).toEqual({ id: 1, name: "Tea" });
    expect(omit(source, ["active"])).toEqual({ id: 1, name: "Tea" });
  });

  it("resolves sleep after the requested timer fires", async () => {
    vi.useFakeTimers();
    try {
      const completed = vi.fn();
      const promise = sleep(25).then(completed);
      await vi.advanceTimersByTimeAsync(24);
      expect(completed).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await promise;
      expect(completed).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
