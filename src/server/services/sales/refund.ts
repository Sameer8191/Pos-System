import "server-only";
export type RefundInput = {
  refundAmount: number;
  saleTotal: number;
  amountPaid: number;
  cashPaid: number;
  previousRefund: number;
  previousCashRefund: number;
  hasCustomer: boolean;
};

/**
 * Split a refund so the same money is never given back twice.
 * A customer's unpaid balance is cleared first; only the rest can be paid in cash.
 * All amounts are integer paise.
 */
export const splitRefund = (input: RefundInput) => {
  const previousCredit = input.previousRefund - input.previousCashRefund;
  const outstanding = input.hasCustomer
    ? Math.max(0, input.saleTotal - input.amountPaid - previousCredit)
    : 0;
  const cashAvailable = Math.max(0, input.cashPaid - input.previousCashRefund);
  const cashRefundAmount = Math.min(
    Math.max(0, input.refundAmount - outstanding),
    cashAvailable,
  );

  return {
    cashRefundAmount,
    ledgerCreditAmount: input.hasCustomer
      ? input.refundAmount - cashRefundAmount
      : 0,
  };
};
