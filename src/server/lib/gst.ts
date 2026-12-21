import "server-only";
import { calculatePercentage, roundMoney } from "./money";

export const calculateGst = (amountPaise: number, gstRateBps: number) => {
  return calculatePercentage(amountPaise, gstRateBps);
};

export const addGst = (amountPaise: number, gstRateBps: number) => {
  const gstAmount = calculateGst(amountPaise, gstRateBps);

  return roundMoney(gstAmount + amountPaise);
};

export const removeGst = (grossPaise: number, gstRateBps: number) => {
  if (!Number.isSafeInteger(gstRateBps) || gstRateBps < 0 || gstRateBps > 10_000) {
    throw new RangeError("GST rate must be non-negative integer basis points");
  }
  const gross = BigInt(roundMoney(grossPaise));
  const rate = BigInt(gstRateBps);
  const basisPointDenominator = BigInt(10_000) + rate;
  const net = Number(
    (gross * BigInt(10_000) + basisPointDenominator / BigInt(2)) /
      basisPointDenominator,
  );
  return roundMoney(net);
};

export const splitGst = (amountPaise: number, gstRateBps: number) => {
  const totalGst = calculateGst(amountPaise, gstRateBps);

  const cgst = Math.floor(totalGst / 2);
  const sgst = roundMoney(totalGst - cgst);

  return { cgst, sgst };
};

//For inter state transactions

export const calculateIgst = (amountPaise: number, gstRateBps: number) => {
  const gst = calculateGst(amountPaise, gstRateBps);

  return gst;
};
