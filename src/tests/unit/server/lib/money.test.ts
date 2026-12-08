import { describe, expect, it } from "vitest";
import {
  calculateCartDiscount,
  calculateCartTotal,
  calculateDiscountedPrice,
  calculateItemTotal,
  calculateSubTotal,
  calculateTax,
  calculateTotalWithTax,
  formatCurrency,
  formatPriceWithoutCurrency,
  roundMoney,
} from "../../../../server/lib/money";

describe("money utilities", () => {
  it("uses integer paise and basis-point rates", () => {
    expect(roundMoney(1_235)).toBe(1_235);
    expect(() => roundMoney(12.35)).toThrow(RangeError);
    expect(calculateTax(20_000, 1_800)).toBe(3_600);
    expect(calculateDiscountedPrice(20_000, 1_000)).toBe(18_000);
  });

  it("calculates item, subtotal, discount, tax and cart totals", () => {
    const items = [
      { price: 1_250, quantity: 2 },
      { price: 800, quantity: 3 },
    ];
    expect(calculateItemTotal(1_250, 2)).toBe(2_500);
    expect(calculateSubTotal(items)).toBe(4_900);
    expect(calculateCartDiscount(4_900, 1_000)).toBe(490);
    expect(calculateTotalWithTax(10_000, 500)).toBe(10_500);
    expect(calculateCartTotal(4_900, 490, 794)).toBe(5_204);
    expect(calculateSubTotal([])).toBe(0);
  });

  it("keeps arithmetic in paise", () => {
    expect(calculateSubTotal([
      { price: 10, quantity: 1 },
      { price: 20, quantity: 1 },
    ])).toBe(30);
    expect(calculateItemTotal(101, 1)).toBe(101);
  });

  it("formats paise as rupees using Indian grouping", () => {
    expect(formatCurrency(123_450)).toContain("1,234.50");
    expect(formatCurrency(123_450)).toContain("₹");
    expect(formatPriceWithoutCurrency(123_456_750)).toBe("12,34,567.50");
  });
});
