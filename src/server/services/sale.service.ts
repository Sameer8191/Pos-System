import "server-only";
import { db } from "../prisma/db";
import type { CreateSaleInput } from "../validators/sale.schema";
import AppError from "../utils/error";
import { calculatePercentage } from "../lib/money";
import { removeGst } from "../lib/gst";
import {
  createSaleLineRecord,
  createSaleRecord,
  createSaleStockEntry,
  decrementInventoryForSale,
} from "../repositories/sale.repo";
import { hasFraction, paiseForQuantity, toMilli } from "../utils/decimal";

const MAX_PRISMA_INT = 2_147_483_647;

/** Prices and totals are integer paise; the server never trusts client prices. */
export const createSale = async (
  data: CreateSaleInput,
  tenantId: string,
  cashierId: string,
  held = false,
) =>
  db.transaction(
    async (tx) => {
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

      const productLines = await Promise.all(
        data.items.map(async (item) => {
          const product = await tx.orm.public.Product.where({
            id: item.productId,
            tenantId,
            isActive: true,
            deletedAt: null,
          }).first();
          if (!product)
            throw new AppError("One or more products are unavailable", 409);

          const taxRate = await tx.orm.public.TaxRate.where({
            id: product.taxRateId,
            tenantId,
            isActive: true,
          }).first();
          if (!taxRate)
            throw new AppError(`Tax rate unavailable for ${product.name}`, 409);
          const unit = await tx.orm.public.Unit.where({
            id: product.unitId,
            tenantId,
          }).first();
          if (!unit) throw new AppError(`Unit unavailable for ${product.name}`, 409);
          if (!unit.allowDecimal && hasFraction(item.quantity)) {
            throw new AppError(
              `${product.name} cannot have fractional quantities`,
              400,
            );
          }
          const grossPaise = paiseForQuantity(
            product.sellingPrice,
            item.quantity,
          );
          if (grossPaise > BigInt(Number.MAX_SAFE_INTEGER)) {
            throw new AppError("Sale amount is too large", 400);
          }
          if (grossPaise < 1n) {
            throw new AppError("Sale line total must be at least one paise", 400);
          }
          const gross = Number(grossPaise);
          return { ...item, product, taxRateBps: taxRate.rateBps, gross };
        }),
      );

      const subtotal = productLines.reduce((sum, line) => sum + line.gross, 0);
      if (!Number.isSafeInteger(subtotal) || subtotal > MAX_PRISMA_INT) {
        throw new AppError("Sale amount is too large", 400);
      }
      if (data.discount > subtotal) {
        throw new AppError("Discount cannot exceed subtotal", 400);
      }

      // Allocate paise proportionally, assigning any rounding remainder to the last line.
      let allocatedDiscount = 0;
      const lines = productLines.map((line, index) => {
        const discountAmount =
          index === productLines.length - 1
            ? data.discount - allocatedDiscount
            : Number(
                (BigInt(data.discount) * BigInt(line.gross)) /
                  BigInt(subtotal),
              );
        allocatedDiscount += discountAmount;
        const afterDiscount = line.gross - discountAmount;
        const taxAmount = line.product.taxInclusive
          ? afterDiscount - removeGst(afterDiscount, line.taxRateBps)
          : calculatePercentage(afterDiscount, line.taxRateBps);
        const lineTotal = line.product.taxInclusive
          ? afterDiscount
          : afterDiscount + taxAmount;
        return { ...line, discountAmount, taxAmount, lineTotal };
      });

      const total = lines.reduce((sum, line) => sum + line.lineTotal, 0);
      const taxTotal = lines.reduce((sum, line) => sum + line.taxAmount, 0);
      if (
        !Number.isSafeInteger(total) ||
        !Number.isSafeInteger(taxTotal) ||
        total > MAX_PRISMA_INT ||
        taxTotal > MAX_PRISMA_INT
      ) {
        throw new AppError("Sale amount is too large", 400);
      }
      if (data.amountPaid > total)
        throw new AppError("Amount paid cannot exceed total", 400);
      if (held && data.amountPaid !== 0)
        throw new AppError("Held bills cannot have payments", 400);
      if (!held && data.paymentMethod !== "CREDIT" && data.amountPaid !== total) {
        throw new AppError("Non-credit payments must pay the full total", 400);
      }

      const balances = new Map<string, { id: string; onHand: string }>();
      for (const line of lines) {
        if (!line.product.trackStock) continue;
        const balance = await tx.orm.public.InventoryBalance.where({
          tenantId,
          storeId: store.id,
          productId: line.product.id,
        }).first();
        if (
          !balance ||
          toMilli(balance.onHand) < toMilli(line.quantity)
        ) {
          throw new AppError(
            `Insufficient stock for ${line.product.name}`,
            409,
          );
        }
        balances.set(line.product.id, balance);
      }

      const sale = await createSaleRecord(tx, {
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
      if (held) {
        await tx.orm.public.Sale.whereUnique({ id: sale.id }).update({ status: "HELD" });
      }

      for (const line of lines) {
        await createSaleLineRecord(tx, {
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

        if (line.product.trackStock && !held) {
          const balance = balances.get(line.product.id)!;
          await decrementInventoryForSale(tx, {
            balanceId: balance.id,
            tenantId,
            onHand: balance.onHand,
            quantity: line.quantity,
          });
          await createSaleStockEntry(tx, {
            tenantId,
            storeId: store.id,
            productId: line.product.id,
            actorId: cashierId,
            saleId: sale.id,
            quantity: line.quantity,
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
    },
    { isolationLevel: "Serializable" },
  );
