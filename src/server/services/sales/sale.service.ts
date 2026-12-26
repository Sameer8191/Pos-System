import "server-only";
import { createHash } from "node:crypto";
import { db } from "../../prisma/db";
import type { CreateSaleInput } from "../../validators/sales/sale.schema";
import AppError from "../../utils/error";
import {
  createSaleLineRecord,
  createSaleRecord,
} from "../../repositories/sales/sale.repo";
import { createAuditLog } from "../../repositories/core/audit-log.repo";
import { createCustomerLedgerEntry } from "../../repositories/sales/customer-ledger.repo";
import { createCashTransaction } from "../../repositories/operations/cash-transaction.repo";
import { createPayment as createPaymentRecord } from "../../repositories/sales/payment.repo";
import { fromMilli, hasFraction, paiseForQuantity, toMilli } from "../../utils/decimal";
import { withDbRetry } from "../../utils/db-retry";
import { recordMovements } from "../inventory/inventory.service";
import { priceSale } from "../catalog/pricing.service";
import { lockOpenShiftByStore } from "../../repositories/operations/shift.repo";
import { createWebhookDeliveries } from "../webhooks/webhook.service";

const MAX_PRISMA_INT = 2_147_483_647;

const hashSaleRequest = (data: CreateSaleInput, held: boolean) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        data.storeId,
        data.customerId ?? null,
        data.discount,
        data.paymentMethod,
        data.amountPaid,
        data.tendered ?? null,
        data.notes ?? null,
        held,
        data.items
          .map((item) => [item.productId, String(toMilli(item.quantity))])
          .sort(([a], [b]) => a.localeCompare(b)),
      ]),
    )
    .digest("hex");

/** Prices and totals are integer paise; the server never trusts client prices. */
export const createSale = async (
  data: CreateSaleInput,
  tenantId: string,
  cashierId: string,
  held = false,
) =>
  withDbRetry(() => db.transaction(
    async (tx) => {
      // A retried request returns the sale that was already saved.
      const requestHash = hashSaleRequest(data, held);
      const existing = await tx.orm.public.Sale.where({
        tenantId,
        clientId: data.clientId,
      }).first();
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new AppError("Sale client ID has already been used", 409);
        }
        const items = await tx.orm.public.SaleLine.where({
          saleId: existing.id,
          tenantId,
        }).all();
        return { ...existing, items };
      }

      const store = await tx.orm.public.Store.where({
        id: data.storeId,
        tenantId,
        isActive: true,
        deletedAt: null,
      }).first();
      if (!store) throw new AppError("Store not found", 404);
      const shift = await lockOpenShiftByStore(tenantId, store.id, tx);
      if (!shift) throw new AppError("An open shift is required to process sales", 409);

      if (data.customerId) {
        const customer = await tx.orm.public.Customer.where({
          id: data.customerId,
          tenantId,
          deletedAt: null,
        }).first();
        if (!customer) throw new AppError("Customer not found", 400);
      }

      const productIds = [...new Set(data.items.map((item) => item.productId))];
      const products = await tx.orm.public.Product
        .where({ tenantId, isActive: true, deletedAt: null })
        .where((product) => product.id.in(productIds)).all();
      const productMap = new Map(products.map((product) => [product.id, product]));
      const storeProducts = productIds.length
        ? await tx.orm.public.StoreProduct.where({ tenantId, storeId: store.id })
          .where((row) => row.productId.in(productIds)).all()
        : [];
      const storeProductMap = new Map(storeProducts.map((row) => [row.productId, row]));
      const taxRateIds = [...new Set(products.map((product) => product.taxRateId))];
      const unitIds = [...new Set(products.map((product) => product.unitId))];
      const [taxRates, units] = await Promise.all([
        taxRateIds.length
          ? tx.orm.public.TaxRate.where({ tenantId, isActive: true })
            .where((taxRate) => taxRate.id.in(taxRateIds)).all()
          : Promise.resolve([]),
        unitIds.length
          ? tx.orm.public.Unit.where({ tenantId })
            .where((unit) => unit.id.in(unitIds)).all()
          : Promise.resolve([]),
      ]);
      const taxRateMap = new Map(taxRates.map((taxRate) => [taxRate.id, taxRate]));
      const unitMap = new Map(units.map((unit) => [unit.id, unit]));

      const productLines = data.items.map((item) => {
          const product = productMap.get(item.productId);
          if (!product) throw new AppError("One or more products are unavailable", 409);
          const storeProduct = storeProductMap.get(product.id);
          if (storeProduct?.isAvailable === false) {
            throw new AppError(`${product.name} is unavailable at this store`, 409);
          }
          const sellingPrice = storeProduct?.sellingPriceOverride ?? product.sellingPrice;
          const taxRate = taxRateMap.get(product.taxRateId);
          if (!taxRate) throw new AppError(`Tax rate unavailable for ${product.name}`, 409);
          const unit = unitMap.get(product.unitId);
          if (!unit) throw new AppError(`Unit unavailable for ${product.name}`, 409);
          if (!unit.allowDecimal && hasFraction(item.quantity)) {
            throw new AppError(
              `${product.name} cannot have fractional quantities`,
              400,
            );
          }
          const grossPaise = paiseForQuantity(
            sellingPrice,
            item.quantity,
          );
          if (grossPaise > BigInt(Number.MAX_SAFE_INTEGER)) {
            throw new AppError("Sale amount is too large", 400);
          }
          if (grossPaise < 1n) {
            throw new AppError("Sale line total must be at least one paise", 400);
          }
          return { ...item, product, sellingPrice, taxRateBps: taxRate.rateBps };
        });

      let priced;
      try {
        priced = priceSale(
          productLines.map((line) => ({
            productId: line.product.id,
            productName: line.product.name,
            sku: line.product.sku,
            quantity: line.quantity,
            unitPrice: line.sellingPrice,
            taxRateBps: line.taxRateBps,
            taxInclusive: line.product.taxInclusive,
          })),
          data.discount,
        );
      } catch (error) {
        if (error instanceof RangeError) {
          throw new AppError(error.message, 400);
        }
        throw error;
      }

      const { subtotal, taxTotal, total } = priced;
      const lines = priced.lines.map((line, index) => ({
        ...line,
        product: productLines[index].product,
        sellingPrice: productLines[index].sellingPrice,
      }));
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
      if (data.paymentMethod === "CREDIT" && !data.customerId) {
        throw new AppError("Credit sales require a customer", 400);
      }
      if (data.paymentMethod === "CREDIT" && data.customerId) {
        const customer = await tx.orm.public.Customer.where({ id: data.customerId, tenantId }).first();
        const ledger = await tx.orm.public.CustomerLedgerEntry.where({ tenantId, customerId: data.customerId }).all();
        const balance = ledger.reduce((sum, entry) => sum + entry.amount, 0);
        if (!customer || balance + total > customer.creditLimit) {
          throw new AppError("Sale exceeds the customer's credit limit", 409);
        }
      }
      if (held && data.amountPaid !== 0)
        throw new AppError("Held bills cannot have payments", 400);
      if (held && data.tendered !== undefined)
        throw new AppError("Held bills cannot have tendered amounts", 400);
      if (!held && data.paymentMethod !== "CREDIT" && data.amountPaid !== total) {
        throw new AppError("Non-credit payments must pay the full total", 400);
      }

      const sale = await createSaleRecord(tx, {
        tenantId,
        clientId: data.clientId,
        requestHash,
        storeId: store.id,
        shiftId: shift.id,
        cashierId,
        customerId: data.customerId ?? null,
        paymentMethod: data.paymentMethod,
        subtotal,
        discount: data.discount,
        taxTotal,
        total,
        amountPaid: data.amountPaid,
        notes: data.notes ?? null,
        status: held ? "HELD" : "COMPLETED",
      });
      if (!held && data.paymentMethod !== "CREDIT" && data.amountPaid > 0) {
        await createPaymentRecord({
          clientId: `sale:${sale.id}:initial-payment`,
          saleId: sale.id,
          storeId: store.id,
          method: data.paymentMethod,
          amount: data.amountPaid,
          tendered: data.paymentMethod === "CASH"
            ? (data.tendered ?? data.amountPaid)
            : undefined,
          reference: "",
        }, tenantId, store.id, undefined, tx);
      }
      await createAuditLog({
        tenantId,
        storeId: store.id,
        userId: cashierId,
        deviceId: null,
        action: held ? "sale.held" : "sale.created",
        entityType: "Sale",
        entityId: sale.id,
        metadata: {
          total,
          amountPaid: data.amountPaid,
          discount: data.discount,
          paymentMethod: data.paymentMethod,
          customerId: data.customerId ?? null,
        },
        ipAddress: null,
      }, tx);
      if (data.customerId && !held) {
        await createCustomerLedgerEntry({
          tenantId,
          storeId: store.id,
          customerId: data.customerId,
          actorId: cashierId,
          amount: total,
          sourceType: "SALE",
          sourceId: sale.id,
          clientRef: `sale:${sale.id}:charge`,
          note: "Sale charge",
        }, tx);
        if (data.amountPaid > 0) {
          await createCustomerLedgerEntry({
            tenantId,
            storeId: store.id,
            customerId: data.customerId,
            actorId: cashierId,
            amount: -data.amountPaid,
            sourceType: "SALE_PAYMENT",
            sourceId: sale.id,
            clientRef: `sale:${sale.id}:initial-payment`,
            note: "Payment at sale",
          }, tx);
        }
      }
      if (!held && data.paymentMethod === "CASH" && data.amountPaid > 0) {
        await createCashTransaction({
          tenantId,
          storeId: store.id,
          actorId: cashierId,
          shiftId: shift.id,
          amount: data.amountPaid,
          method: "CASH",
          sourceType: "SALE",
          sourceId: sale.id,
          idempotencyKey: `sale:${sale.id}:cash-receipt`,
          note: "Cash received at sale",
        }, tx);
      }

      const stockMovements = new Map<string, {
        productId: string;
        productName: string;
        quantity: bigint;
      }>();

      for (const line of lines) {
        await createSaleLineRecord(tx, {
          tenantId,
          saleId: sale.id,
          productId: line.product.id,
          productName: line.product.name,
          sku: line.product.sku,
          quantity: line.quantity,
          unitPrice: line.sellingPrice,
          taxRateBps: line.taxRateBps,
          taxInclusive: line.product.taxInclusive,
          discountAmount: line.discountAmount,
          taxAmount: line.taxAmount,
          lineTotal: line.lineTotal,
        });

        if (line.product.trackStock && !held) {
          const movement = stockMovements.get(line.product.id) ?? {
            productId: line.product.id,
            productName: line.product.name,
            quantity: 0n,
          };
          movement.quantity += toMilli(line.quantity);
          stockMovements.set(line.product.id, movement);
        }
      }

      // Aggregate repeated product lines and lock products in a stable order.
      // Inventory movements share the same balance and ledger update path as
      // receiving and adjustments.
      if (stockMovements.size > 0) {
        await recordMovements(
          [...stockMovements.values()]
            .sort((a, b) => a.productId.localeCompare(b.productId))
            .map((movement) => ({
              storeId: store.id,
              productId: movement.productId,
              quantityDelta: fromMilli(-movement.quantity),
              reason: "SALE" as const,
              saleId: sale.id,
              label: movement.productName,
            })),
          tenantId,
          cashierId,
          tx,
        );
      }

      await tx.orm.public.SyncChange.create({
        tenantId,
        storeId: store.id,
        entityType: "SALE",
        entityId: sale.id,
        operation: "UPSERT",
        payload: {
          id: sale.id,
          tenantId,
          storeId: store.id,
          invoiceNumber: null,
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
          subtotal,
          discount: data.discount,
          taxAmount: taxTotal,
          totalAmount: total,
          status: held ? "HELD" : "COMPLETED",
          createdAt: sale.createdAt.getTime(),
          syncedAt: sale.createdAt.getTime(),
        },
      });

      if (!held) {
        await createWebhookDeliveries(tx, tenantId, "sale.created", {
          id: sale.id,
          tenantId,
          storeId: store.id,
          status: sale.status,
          total: sale.total,
          amountPaid: sale.amountPaid,
          createdAt: sale.createdAt.toISOString(),
          items: lines.map((line) => ({
            productId: line.product.id,
            productName: line.product.name,
            quantity: line.quantity,
            lineTotal: line.lineTotal,
          })),
        });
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
  ));
