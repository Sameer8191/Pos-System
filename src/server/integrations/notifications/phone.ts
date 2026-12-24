import "server-only";

/** Normalize Indian mobile numbers to digits with country code for provider APIs. */
export const normalizeIndianMobile = (input: string): string => {
  const trimmed = input.trim();
  if (!/^[+\d\s().-]+$/.test(trimmed)) throw new Error("Customer mobile number is invalid");
  let digits = trimmed.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 11) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  if (!/^91[6-9]\d{9}$/.test(digits)) throw new Error("Customer mobile number must be a valid Indian mobile number");
  return digits;
};
