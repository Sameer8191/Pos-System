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
  it("rounds to two decimal places and calculates percentages", () => {
    expect(roundMoney(12.345)).toBe(12.35);
    expect(calculateTax(200, 18)).toBe(36);
    expect(calculateDiscountedPrice(200, 10)).toBe(180);
  });

  it("calculates item, subtotal, discount, tax-inclusive and cart totals", () => {
    const items = [
      { price: 12.5, quantity: 2 },
      { price: 8, quantity: 3 },
    ];

    expect(calculateItemTotal(12.5, 2)).toBe(25);
    expect(calculateSubTotal(items)).toBe(49);
    expect(calculateCartDiscount(49, 10)).toBe(4.9);
    expect(calculateTotalWithTax(100, 5)).toBe(105);
    expect(calculateCartTotal(49, 4.9, 7.938)).toBe(52.04);
    expect(calculateSubTotal([])).toBe(0);
  });

  it("keeps line and cart arithmetic in paise", () => {
    expect(calculateSubTotal([
      { price: 0.1, quantity: 1 },
      { price: 0.2, quantity: 1 },
    ])).toBe(0.3);
    expect(calculateItemTotal(1.005, 1)).toBe(1.01);
  });

  it("formats rupee currency and currency-free prices using Indian grouping", () => {
    expect(formatCurrency(1234.5)).toContain("1,234.50");
    expect(formatCurrency(1234.5)).toContain("₹");
    expect(formatPriceWithoutCurrency(1234567.5)).toBe("12,34,567.50");
  });
});
