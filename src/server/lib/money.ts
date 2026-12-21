import "server-only";
const toMinorUnits = (amount: number): number => {
  if (!Number.isFinite(amount)) {
    throw new RangeError("Money amounts must be finite numbers");
  }

  if (!Number.isSafeInteger(amount)) {
    throw new RangeError("Money amounts must be integer paise within the supported range");
  }
  return amount;
};

const fromMinorUnits = (amount: number): number => {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError("Money calculation exceeds the supported paise range");
  }
  return amount;
};

export const formatCurrency = (amount: number): string => {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(roundMoney(amount) / 100);
};

export const roundMoney = (amount: number): number => {
  return fromMinorUnits(toMinorUnits(amount));
};

/** Calculates a basis-point rate (e.g. 1800 = 18%) over integer paise. */
export const calculatePercentage = (
  amount: number,
  rateBps: number,
): number => {
  if (!Number.isSafeInteger(rateBps) || rateBps < 0 || rateBps > 10_000) {
    throw new RangeError("Rates must be integer basis points between 0 and 10000");
  }
  const amountPaise = BigInt(toMinorUnits(amount));
  const rate = BigInt(rateBps);
  const roundedPaise = (amountPaise * rate + BigInt(5_000)) / BigInt(10_000);
  const result = Number(roundedPaise);
  return fromMinorUnits(result);
};

export const calculateDiscountedPrice = (
  amount: number,
  discountRateBps: number,
): number => {
  if (!Number.isSafeInteger(discountRateBps) || discountRateBps < 0 || discountRateBps > 10_000) {
    throw new RangeError("Discount rate must be between 0 and 10000 basis points");
  }
  return fromMinorUnits(toMinorUnits(amount) - calculatePercentage(amount, discountRateBps));
};

export const calculateTax = (amount: number, taxRateBps: number): number => {
  return calculatePercentage(amount, taxRateBps);
};

export type CartItem = {
  price: number;
  quantity: number;
};

export const calculateTotalWithTax = (
  amount: number,
  taxRateBps: number,
): number => {
  return fromMinorUnits(
    toMinorUnits(amount) + toMinorUnits(calculateTax(amount, taxRateBps)),
  );
};

export const calculateSubTotal = (items: CartItem[]): number => {
  const subtotalMinorUnits = items.reduce(
    (subtotal, item) => subtotal + toMinorUnits(calculateItemTotal(item.price, item.quantity)),
    0,
  );
  return fromMinorUnits(subtotalMinorUnits);
};

export const calculateCartDiscount = (
  subtotal: number,
  discountRateBps: number,
): number => {
  return calculatePercentage(subtotal, discountRateBps);
};

// export const calculateCartTax = (
//   taxableAmount: number,
//   taxPercentage: number,
// ): number => {
//   return calculateTax(taxableAmount, taxPercentage);
// };

export const calculateCartTotal = (
  subtotal: number,
  discountAmount: number,
  taxAmount: number,
): number => {
  return fromMinorUnits(
    toMinorUnits(subtotal) -
      toMinorUnits(discountAmount) +
      toMinorUnits(taxAmount),
  );
};

export const calculateItemTotal = (price: number, quantity: number): number => {
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new RangeError("Quantity must be a non-negative whole number");
  }
  const total = BigInt(toMinorUnits(price)) * BigInt(quantity);
  return fromMinorUnits(Number(total));
};

export const formatPriceWithoutCurrency = (amount: number): string => {
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(roundMoney(amount) / 100);
};
