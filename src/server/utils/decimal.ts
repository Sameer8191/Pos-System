import "server-only";
// Quantities are NumericString(14,3). These helpers convert to integer
// milli-units (1.5 -> 1500n), so adding and comparing is exact.

export const toMilli = (value: string): bigint => {
  const negative = value.startsWith("-");
  const [int, frac = ""] = (negative ? value.slice(1) : value).split(".");
  const milli = BigInt(int || "0") * 1000n + BigInt(frac.padEnd(3, "0").slice(0, 3));
  return negative ? -milli : milli;
};

export const fromMilli = (milli: bigint): string => {
  const negative = milli < 0n;
  const abs = negative ? -milli : milli;
  const int = abs / 1000n;
  const frac = (abs % 1000n).toString().padStart(3, "0");
  return `${negative ? "-" : ""}${int}.${frac}`;
};

export const hasFraction = (value: string): boolean => toMilli(value) % 1000n !== 0n;

export const paiseForQuantity = (pricePaise: number, quantity: string): bigint => {
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0) {
    throw new RangeError("Price must be a non-negative integer number of paise");
  }

  return (BigInt(pricePaise) * toMilli(quantity) + 500n) / 1000n;
};