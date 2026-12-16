import "server-only";

import { calculatePercentage } from "../../lib/money";
import { removeGst } from "../../lib/gst";

export type TaxBreakdown = {
  taxableAmount: number;
  taxAmount: number;
  grossAmount: number;
};

/** Calculate tax for an amount whose price may already include GST. */
export const calculateTaxBreakdown = (
  amountPaise: number,
  rateBps: number,
  taxInclusive: boolean,
): TaxBreakdown => {
  const taxableAmount = taxInclusive
    ? removeGst(amountPaise, rateBps)
    : amountPaise;
  const taxAmount = taxInclusive
    ? amountPaise - taxableAmount
    : calculatePercentage(amountPaise, rateBps);
  return {
    taxableAmount,
    taxAmount,
    grossAmount: taxInclusive ? amountPaise : amountPaise + taxAmount,
  };
};
