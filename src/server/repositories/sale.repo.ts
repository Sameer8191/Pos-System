import "server-only";

import type { Tx } from "../prisma/db";
import type { CreateSaleInput } from "../validators/sale.schema";
import { fromMilli, toMilli } from "../utils/decimal";

type SaleRecordInput = {
  tenantId: string;
  storeId: string;
  cashierId: string;
  customerId: string | null;
  paymentMethod: CreateSaleInput["paymentMethod"];
  subtotal: number;
  discount: number;
  taxTotal: number;
  total: number;
  amountPaid: number;
  notes: string | null;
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
  discountAmount: number;
  taxAmount: number;
  lineTotal: number;
};

export const createSaleRecord = (tx: Tx, data: SaleRecordInput) =>
  tx.orm.public.Sale.create(data);

export const createSaleLineRecord = (tx: Tx, data: SaleLineRecordInput) =>
  tx.orm.public.SaleLine.create(data);

export const decrementInventoryForSale = (
  tx: Tx,
  input: {
    balanceId: string;
    tenantId: string;
    onHand: string;
    quantity: string;
  },
) =>
  tx.orm.public.InventoryBalance.where({
    id: input.balanceId,
    tenantId: input.tenantId,
  }).update({
    onHand: fromMilli(toMilli(input.onHand) - toMilli(input.quantity)),
  });

export const createSaleStockEntry = (
  tx: Tx,
  input: {
    tenantId: string;
    storeId: string;
    productId: string;
    actorId: string;
    saleId: string;
    quantity: string;
  },
) =>
  tx.orm.public.StockLedger.create({
    tenantId: input.tenantId,
    storeId: input.storeId,
    productId: input.productId,
    actorId: input.actorId,
    saleId: input.saleId,
    quantityDelta: fromMilli(-toMilli(input.quantity)),
    reason: "SALE",
    note: null,
  });
