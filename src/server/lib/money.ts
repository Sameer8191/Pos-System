const toMinorUnits = (amount: number): number => {
  if (!Number.isFinite(amount)) {
    throw new RangeError("Money amounts must be finite numbers");
  }

  const minorUnits = Math.round((amount + Number.EPSILON) * 100);
  if (!Number.isSafeInteger(minorUnits)) {
    throw new RangeError("Money amount is outside the supported range");
  }
  return minorUnits;
};

const fromMinorUnits = (amount: number): number => amount / 100;

export const formatCurrency = (amount: number): string => {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
  }).format(roundMoney(amount));
};

export const roundMoney = (amount: number): number => {
  return fromMinorUnits(toMinorUnits(amount));
};

export const calculatePercentage = (
  amount: number,
  percentage: number,
): number => {
  if (!Number.isFinite(percentage)) {
    throw new RangeError("Percentages must be finite numbers");
  }
  return fromMinorUnits(Math.round((toMinorUnits(amount) * percentage) / 100));
};

export const calculateDiscountedPrice = (
  amount: number,
  discountPercentage: number,
): number => {
  return fromMinorUnits(
    toMinorUnits(amount) - toMinorUnits(calculatePercentage(amount, discountPercentage)),
  );
};

export const calculateTax = (amount: number, taxPercentage: number): number => {
  return calculatePercentage(amount, taxPercentage);
};

export type CartItem = {
  price: number;
  quantity: number;
};

export const calculateTotalWithTax = (
  amount: number,
  taxPercentage: number,
): number => {
  return fromMinorUnits(
    toMinorUnits(amount) + toMinorUnits(calculateTax(amount, taxPercentage)),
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
  discountPercentage: number,
): number => {
  return calculatePercentage(subtotal, discountPercentage);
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
  if (!Number.isFinite(quantity)) {
    throw new RangeError("Quantity must be a finite number");
  }
  return fromMinorUnits(Math.round(toMinorUnits(price) * quantity));
};

export const formatPriceWithoutCurrency = (amount: number): string => {
  return new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(roundMoney(amount));
};
