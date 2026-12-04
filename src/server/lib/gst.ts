import { calculatePercentage, roundMoney } from "./money";

export const calculateGst = (amount: number, gstRate: number) => {
  return calculatePercentage(amount, gstRate);
};

export const addGst = (amount: number, gst: number) => {
  const gstAmount = calculateGst(amount, gst);

  return roundMoney(gstAmount + amount);
};

export const removeGst = (amount: number, gstRate: number) => {
  return roundMoney(amount / (1 + gstRate / 100));
};

export const splitGst = (amount: number, gstRate: number) => {
  const totalGst = calculateGst(amount, gstRate);

  const cgst = roundMoney(totalGst / 2);
  const sgst = roundMoney(totalGst - cgst);

  return { cgst, sgst };
};

//For inter state transactions

export const calculateIgst = (amount: number, gstRate: number) => {
  const gst = calculateGst(amount, gstRate);

  return gst;
};
