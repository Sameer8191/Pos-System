import "server-only";

import type { Tx } from "../../prisma/db";
import type { CreateSaleInput } from "../../validators/sales/sale.schema";

type SaleRecordInput = {
  tenantId: string;
  clientId: string;
  requestHash: string;
  storeId: string;
  shiftId: string | null;
  cashierId: string;
  customerId: string | null;
  paymentMethod: CreateSaleInput["paymentMethod"];
  subtotal: number;
  discount: number;
  taxTotal: number;
  total: number;
  amountPaid: number;
  notes: string | null;
  status: "HELD" | "COMPLETED";
  createdAt?: Date;
  placeOfSupplyStateCode: string | null;
};

type SaleLineRecordInput = {
  tenantId: string;
  saleId: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: string;
  unitPrice: number;
  taxRateBps: number;
  taxInclusive: boolean;
  hsnCode: string | null;
  purchaseCost: number | null;
  discountAmount: number;
  taxAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  lineTotal: number;
};

export const createSaleRecord = (tx: Tx, data: SaleRecordInput) =>
  tx.orm.public.Sale.create(data);

export const createSaleLineRecord = (tx: Tx, data: SaleLineRecordInput) =>
  tx.orm.public.SaleLine.create(data);
