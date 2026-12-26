import "server-only";

import { calculateTaxBreakdown } from "../catalog/tax.service";
import { paiseForQuantity } from "../../utils/decimal";

export type PricedLineInput = {
  productId: string;
  productName: string;
  sku: string;
  quantity: string;
  unitPrice: number;
  taxRateBps: number;
  taxInclusive: boolean;
};

export type PricedLine = PricedLineInput & {
  gross: number;
  discountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  lineTotal: number;
};

/** Apply a sale-level discount proportionally, spreading rounding across lines. */
export const priceSale = (items: PricedLineInput[], discount: number) => {
  if (!Number.isSafeInteger(discount) || discount < 0) {
    throw new RangeError("Discount must be a non-negative integer number of paise");
  }
  const grossLines = items.map((item) => {
    const grossPaise = paiseForQuantity(item.unitPrice, item.quantity);
    if (grossPaise > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new RangeError("Sale line amount exceeds the supported range");
    }
    const gross = Number(grossPaise);
    if (!Number.isSafeInteger(gross) || gross < 0) {
      throw new RangeError("Sale line amount exceeds the supported range");
    }
    return { ...item, gross };
  });
  const subtotal = grossLines.reduce((sum, line) => sum + line.gross, 0);
  if (!Number.isSafeInteger(subtotal) || discount >= subtotal && subtotal > 0) {
    throw new RangeError("Discount must be less than subtotal");
  }

  // Cumulative allocation: shares always add up to the discount and no line's
  // share can exceed its own gross.
  let runningGross = 0n;
  let allocatedDiscount = 0;
  const lines = grossLines.map((line): PricedLine => {
    runningGross += BigInt(line.gross);
    const allocatedUpToHere =
      subtotal === 0
        ? 0
        : Number((BigInt(discount) * runningGross) / BigInt(subtotal));
    const discountAmount = allocatedUpToHere - allocatedDiscount;
    allocatedDiscount = allocatedUpToHere;
    const net = line.gross - discountAmount;
    const tax = calculateTaxBreakdown(net, line.taxRateBps, line.taxInclusive);
    return {
      ...line,
      discountAmount,
      taxableAmount: tax.taxableAmount,
      taxAmount: tax.taxAmount,
      lineTotal: tax.grossAmount,
    };
  });
  const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  const taxTotal = lines.reduce((sum, line) => sum + line.taxAmount, 0);
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(taxTotal)) {
    throw new RangeError("Sale total exceeds the supported range");
  }
  return { subtotal, discount, taxTotal, total, lines };
};
