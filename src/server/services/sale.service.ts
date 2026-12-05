import "server-only";
import { db } from "../prisma/db";
import type { CreateSaleInput } from "../validators/sale.schema";
import AppError from "../utils/error";
import { calculatePercentage } from "../lib/money";
import { removeGst } from "../lib/gst";

/** Prices and totals are integer paise; the server never trusts client prices. */
export const createSale = async (
  data: CreateSaleInput,
  tenantId: string,
  cashierId: string,
) => db.transaction(async (tx) => {
  const store = await tx.orm.public.Store.where({
    id: data.storeId,
    tenantId,
    isActive: true,
    deletedAt: null,
  }).first();
  if (!store) throw new AppError("Store not found", 404);

  if (data.customerId) {
    const customer = await tx.orm.public.Customer.where({
      id: data.customerId,
      tenantId,
      deletedAt: null,
    }).first();
    if (!customer) throw new AppError("Customer not found", 400);
  }

  const productLines = await Promise.all(data.items.map(async (item) => {
    const product = await tx.orm.public.Product.where({
      id: item.productId,
      tenantId,
      isActive: true,
      deletedAt: null,
    }).first();
    if (!product) throw new AppError("One or more products are unavailable", 409);

    const taxRate = await tx.orm.public.TaxRate.where({
      id: product.taxRateId,
      tenantId,
      isActive: true,
    }).first();
    if (!taxRate) throw new AppError(`Tax rate unavailable for ${product.name}`, 409);
    const gross = product.sellingPrice * item.quantity;
    if (!Number.isSafeInteger(gross)) throw new AppError("Sale amount is too large", 400);
    return { ...item, product, taxRateBps: taxRate.rateBps, gross };
  }));

  const subtotal = productLines.reduce((sum, line) => sum + line.gross, 0);
  if (!Number.isSafeInteger(subtotal) || data.discount > subtotal) {
    throw new AppError("Discount cannot exceed subtotal", 400);
  }

  // Allocate paise proportionally, assigning any rounding remainder to the last line.
  let allocatedDiscount = 0;
  const lines = productLines.map((line, index) => {
    const discountAmount = index === productLines.length - 1
      ? data.discount - allocatedDiscount
      : Math.floor((data.discount * line.gross) / subtotal);
    allocatedDiscount += discountAmount;
    const afterDiscount = line.gross - discountAmount;
    const taxAmount = line.product.taxInclusive
      ? afterDiscount - removeGst(afterDiscount, line.taxRateBps)
      : calculatePercentage(afterDiscount, line.taxRateBps);
    const lineTotal = line.product.taxInclusive ? afterDiscount : afterDiscount + taxAmount;
    return { ...line, discountAmount, taxAmount, lineTotal };
  });

  const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
  const taxTotal = lines.reduce((sum, line) => sum + line.taxAmount, 0);
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(taxTotal)) {
    throw new AppError("Sale amount is too large", 400);
  }
  if (data.amountPaid > total) throw new AppError("Amount paid cannot exceed total", 400);
  if (data.paymentMethod !== "CREDIT" && data.amountPaid !== total) {
    throw new AppError("Non-credit payments must pay the full total", 400);
  }

  const balances = new Map<string, { id: string; onHand: number }>();
  for (const line of lines) {
    if (!line.product.trackStock) continue;
    const balance = await tx.orm.public.InventoryBalance.where({
      tenantId,
      storeId: store.id,
      productId: line.product.id,
    }).first();
    if (!balance || balance.onHand < line.quantity) {
      throw new AppError(`Insufficient stock for ${line.product.name}`, 409);
    }
    balances.set(line.product.id, balance);
  }

  const sale = await tx.orm.public.Sale.create({
    tenantId,
    storeId: store.id,
    cashierId,
    customerId: data.customerId ?? null,
    paymentMethod: data.paymentMethod,
    subtotal,
    discount: data.discount,
    taxTotal,
    total,
    amountPaid: data.amountPaid,
    notes: data.notes ?? null,
  });

  for (const line of lines) {
    await tx.orm.public.SaleLine.create({
      tenantId,
      saleId: sale.id,
      productId: line.product.id,
      productName: line.product.name,
      sku: line.product.sku,
      quantity: line.quantity,
      unitPrice: line.product.sellingPrice,
      taxRateBps: line.taxRateBps,
      taxInclusive: line.product.taxInclusive,
      discountAmount: line.discountAmount,
      taxAmount: line.taxAmount,
      lineTotal: line.lineTotal,
    });

    if (line.product.trackStock) {
      const balance = balances.get(line.product.id)!;
      await tx.orm.public.InventoryBalance.whereUnique({ id: balance.id }).update({
        onHand: balance.onHand - line.quantity,
      });
      await tx.orm.public.StockLedger.create({
        tenantId,
        storeId: store.id,
        productId: line.product.id,
        actorId: cashierId,
        saleId: sale.id,
        quantityDelta: -line.quantity,
        reason: "SALE",
        note: null,
      });
    }
  }

  return {
    ...sale,
    items: lines.map((line) => ({
      productId: line.product.id,
      productName: line.product.name,
      sku: line.product.sku,
      quantity: line.quantity,
      unitPrice: line.product.sellingPrice,
      taxRateBps: line.taxRateBps,
      taxInclusive: line.product.taxInclusive,
      discountAmount: line.discountAmount,
      taxAmount: line.taxAmount,
      lineTotal: line.lineTotal,
    })),
  };
}, { isolationLevel: "Serializable" });
