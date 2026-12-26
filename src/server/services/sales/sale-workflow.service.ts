import { splitRefund } from "../sales/refund";
import "server-only";
import { db, type Tx } from "../../prisma/db";
import AppError from "../../utils/error";
import { fromMilli, hasFraction, toMilli } from "../../utils/decimal";
import type { CreateReturnInput } from "../../validators/sales/return.schema";
import { createAuditLog } from "../../repositories/core/audit-log.repo";
import { createCustomerLedgerEntry } from "../../repositories/sales/customer-ledger.repo";
import { createCashTransaction } from "../../repositories/operations/cash-transaction.repo";
import {
  createPayment as createPaymentRecord,
  findPaymentsBySaleId,
} from "../../repositories/sales/payment.repo";
import { withDbRetry } from "../../utils/db-retry";
import { recordMovements, type MovementInput } from "../inventory/inventory.service";
import { lockOpenShiftByStore } from "../../repositories/operations/shift.repo";
import { createWebhookDeliveries } from "../webhooks/webhook.service";

const restoreStock = async (
  tx: Tx,
  input: {
    tenantId: string;
    storeId: string;
    actorId: string;
    saleId: string;
    productId: string;
    quantityMilli: bigint;
    reason: "SALE_RETURN" | "SALE_VOID";
  },
) => {
  await recordMovements(
    [
      {
        storeId: input.storeId,
        productId: input.productId,
        quantityDelta: fromMilli(input.quantityMilli),
        reason: input.reason,
        saleId: input.saleId,
        note: input.reason === "SALE_RETURN" ? "Sale return" : "Voided sale",
      },
    ],
    input.tenantId,
    input.actorId,
    tx,
  );
};

export const resumeSale = async (
  saleId: string,
  tenantId: string,
  storeId: string,
  actorId: string,
  paymentMethod: "CASH" | "CARD" | "UPI" | "CREDIT" | "WALLET" | "OTHER",
  amountPaid: number,
  tendered?: number,
) =>
  withDbRetry(() => db.transaction(
    async (tx) => {
      const sale = await tx.orm.public.Sale.where({
        id: saleId,
        tenantId,
        storeId,
      }).first();
      if (!sale || sale.status !== "HELD")
        throw new AppError("Held sale not found", 404);
      const shift = await lockOpenShiftByStore(tenantId, storeId, tx);
      if (!shift) throw new AppError("An open shift is required to resume sales", 409);
      if (
        amountPaid > sale.total ||
        (paymentMethod === "CREDIT" && amountPaid !== 0) ||
        (paymentMethod !== "CREDIT" && amountPaid !== sale.total) ||
        (paymentMethod === "CASH" && tendered !== undefined && tendered < amountPaid) ||
        (paymentMethod !== "CASH" && tendered !== undefined)
      ) {
        throw new AppError("Payment does not match the sale balance", 400);
      }
      if (paymentMethod === "CREDIT" && !sale.customerId) {
        throw new AppError("Credit sales require a customer", 400);
      }
      const lines = await tx.orm.public.SaleLine.where({
        saleId,
        tenantId,
      }).all();
      const productIds = [...new Set(lines.map((line) => line.productId))];
      const products = productIds.length
        ? await tx.orm.public.Product.where({ tenantId })
          .where((product) => product.id.in(productIds)).all()
        : [];
      const productMap = new Map(products.map((product) => [product.id, product]));
      const unitIds = [...new Set(products.map((product) => product.unitId))];
      const units = unitIds.length
        ? await tx.orm.public.Unit.where({ tenantId })
          .where((unit) => unit.id.in(unitIds)).all()
        : [];
      const unitMap = new Map(units.map((unit) => [unit.id, unit]));
      const movements: MovementInput[] = [];
      for (const line of lines) {
        const product = productMap.get(line.productId);
        if (!product?.trackStock) continue;
        const unit = unitMap.get(product.unitId);
        if (!unit) throw new AppError(`Unit unavailable for ${line.productName}`, 409);
        if (!unit.allowDecimal && hasFraction(line.quantity)) {
          throw new AppError(
            `${line.productName} cannot have fractional quantities`,
            409,
          );
        }
        movements.push({
          storeId,
          productId: line.productId,
          quantityDelta: fromMilli(-toMilli(line.quantity)),
          reason: "SALE",
          saleId,
          label: line.productName,
        });
      }
      if (movements.length > 0) {
        await recordMovements(movements, tenantId, actorId, tx);
      }
      if (sale.customerId) {
        await createCustomerLedgerEntry({
          tenantId,
          storeId,
          customerId: sale.customerId,
          actorId,
          amount: sale.total,
          sourceType: "SALE",
          sourceId: saleId,
          clientRef: `sale:${saleId}:charge`,
          note: "Sale charge",
        }, tx);
        if (amountPaid > 0) {
          await createCustomerLedgerEntry({
            tenantId,
            storeId,
            customerId: sale.customerId,
            actorId,
            amount: -amountPaid,
            sourceType: "SALE_PAYMENT",
            sourceId: saleId,
            clientRef: `sale:${saleId}:initial-payment`,
            note: "Payment at sale",
          }, tx);
        }
      }
      if (paymentMethod === "CASH" && amountPaid > 0) {
        await createCashTransaction({
          tenantId,
          storeId,
          actorId,
          shiftId: shift.id,
          amount: amountPaid,
          method: "CASH",
          sourceType: "SALE",
          sourceId: saleId,
          idempotencyKey: `sale:${saleId}:cash-receipt`,
          note: "Cash received at sale",
        }, tx);
      }
      if (paymentMethod !== "CREDIT" && amountPaid > 0) {
        await createPaymentRecord({
          clientId: `sale:${saleId}:initial-payment`,
          saleId,
          storeId,
          method: paymentMethod,
          amount: amountPaid,
          tendered: paymentMethod === "CASH" ? (tendered ?? amountPaid) : undefined,
          reference: "",
        }, tenantId, storeId, undefined, tx);
      }
      const updated = await tx.orm.public.Sale.where({
        id: saleId,
        tenantId,
        storeId,
        status: "HELD",
      }).update({
        status: "COMPLETED",
        paymentMethod,
        amountPaid,
        shiftId: shift.id,
      });
      if (!updated) {
        throw new AppError("Held sale changed concurrently", 409);
      }
      await createAuditLog({
        tenantId,
        storeId,
        userId: actorId,
        deviceId: null,
        action: "sale.resumed",
        entityType: "Sale",
        entityId: saleId,
        metadata: {
          paymentMethod,
          amountPaid,
        },
        ipAddress: null,
      }, tx);
      return updated;
    },
    { isolationLevel: "Serializable" },
  ));

export const voidSale = async (
  saleId: string,
  tenantId: string,
  storeId: string,
  actorId: string,
  reason: string,
) =>
  withDbRetry(() => db.transaction(
    async (tx) => {
      const sale = await tx.orm.public.Sale.where({
        id: saleId,
        tenantId,
        storeId,
      }).first();
      if (!sale || !["COMPLETED", "HELD"].includes(String(sale.status)))
        throw new AppError("Sale cannot be voided", 409);
      const shift = await lockOpenShiftByStore(tenantId, storeId, tx);
      if (!shift) throw new AppError("An open shift is required to void sales", 409);
      const completedPayments = await tx.orm.public.Payment.where({
        tenantId,
        storeId,
        saleId,
        status: "COMPLETED",
      }).all();
      if (sale.status === "COMPLETED") {
        const entries = await tx.orm.public.StockLedger.where({
          tenantId,
          storeId,
          saleId,
          reason: "SALE",
        }).all();
        for (const entry of entries) {
          const quantityMilli = -toMilli(entry.quantityDelta);
          if (quantityMilli > 0n)
            await restoreStock(tx, {
              tenantId,
              storeId,
              actorId,
              saleId,
              productId: entry.productId,
              quantityMilli,
              reason: "SALE_VOID",
            });
        }
        if (sale.paymentMethod === "CASH" && sale.amountPaid > 0) {
          await createCashTransaction({
            tenantId,
            storeId,
            actorId,
            shiftId: shift.id,
            amount: -sale.amountPaid,
            method: "CASH",
            sourceType: "SALE_VOID",
            sourceId: saleId,
            idempotencyKey: `sale-void:${saleId}:initial-cash-reversal`,
            note: "Reverse cash received at sale void",
          }, tx);
        }
        for (const payment of completedPayments) {
          if (payment.method !== "CASH") continue;
          await createCashTransaction({
            tenantId,
            storeId,
            actorId,
            shiftId: shift.id,
            amount: -payment.amount,
            method: "CASH",
            sourceType: "PAYMENT_VOID",
            sourceId: payment.id,
            idempotencyKey: `sale-void:${saleId}:payment:${payment.id}:cash-reversal`,
            note: "Reverse cash payment for voided sale",
          }, tx);
        }
        await tx.orm.public.Payment.where({
          tenantId,
          storeId,
          saleId,
          status: "COMPLETED",
        }).updateAll({ status: "VOIDED", voidedAt: new Date() });
      }
      if (sale.customerId) {
        const ledgerEntries = await tx.orm.public.CustomerLedgerEntry.where({
          tenantId,
          storeId,
          customerId: sale.customerId,
          sourceId: saleId,
        }).all();
        for (const payment of completedPayments) {
          ledgerEntries.push(
            ...await tx.orm.public.CustomerLedgerEntry.where({
              tenantId,
              storeId,
              customerId: sale.customerId,
              sourceId: payment.id,
            }).all(),
          );
        }
        for (const entry of ledgerEntries) {
          await createCustomerLedgerEntry({
            tenantId,
            storeId,
            customerId: sale.customerId,
            actorId,
            amount: -entry.amount,
            sourceType: "SALE_VOID",
            sourceId: saleId,
            clientRef: `sale-void:${saleId}:customer:${entry.id}`,
            note: "Reverse customer ledger entry for voided sale",
          }, tx);
        }
      }
      const updated = await tx.orm.public.Sale.where({
        id: saleId,
        tenantId,
        storeId,
        status: sale.status,
      }).update({ status: "VOID" });
      if (!updated) {
        throw new AppError("Sale changed concurrently", 409);
      }
      await tx.orm.public.SyncChange.create({
        tenantId,
        storeId,
        entityType: "SALE",
        entityId: saleId,
        operation: "UPDATE",
        payload: { id: saleId, status: "VOIDED", updatedAt: new Date().toISOString() },
      });
      await createAuditLog({
        tenantId,
        storeId,
        userId: actorId,
        deviceId: null,
        action: "sale.void",
        entityType: "Sale",
        entityId: saleId,
        metadata: { reason, priorStatus: sale.status },
        ipAddress: null,
      }, tx);
      return updated;
    },
    { isolationLevel: "Serializable" },
  ));

export const returnSaleItems = async (
  data: CreateReturnInput,
  tenantId: string,
  storeId: string,
  actorId: string,
) =>
  withDbRetry(() => db.transaction(
    async (tx) => {
      const sale = await tx.orm.public.Sale.where({
        id: data.saleId,
        tenantId,
        storeId,
      }).first();
      if (
        !sale ||
        !["COMPLETED", "PARTIALLY_REFUNDED", "REFUNDED"].includes(String(sale.status))
      )
        throw new AppError("Sale cannot be returned", 409);
      const auditRows = await tx.orm.public.AuditLog.where({
        tenantId,
        storeId,
        entityType: "SaleReturn",
        entityId: data.saleId,
      }).all();
      const persistedReturns = await tx.orm.public.SaleReturn.where({
        tenantId,
        storeId,
        saleId: data.saleId,
      }).all();
      const persistedClientIds = new Set(persistedReturns.map((item) => item.clientId));
      const legacyAuditRows = auditRows.filter((row) => {
        const metadata = row.metadata as { clientId?: string } | null;
        return !metadata?.clientId || !persistedClientIds.has(metadata.clientId);
      });
      const duplicate = await tx.orm.public.AuditLog.where({
        tenantId,
        storeId,
        action: "sale.return",
        idempotencyKey: data.clientId,
      }).first();
      if (duplicate) {
        const sameSale = duplicate.entityId === data.saleId;
        const metadata = duplicate.metadata as {
          clientId?: string;
          reason?: string;
          items?: { saleLineId: string; quantity: string | number }[];
        } | null;
        const samePayload =
          metadata?.reason === data.reason &&
          metadata.items?.length === data.items.length &&
          data.items.every((item) =>
            metadata.items?.some(
              (saved) =>
                saved.saleLineId === item.saleLineId &&
                String(saved.quantity) === String(item.quantity),
            ),
          );
        if (!sameSale || metadata?.clientId !== data.clientId || !samePayload) {
          throw new AppError("Return client ID has already been used", 409);
        }
        return duplicate.metadata;
      }
      if (sale.status === "REFUNDED") throw new AppError("Sale cannot be returned", 409);
      const shift = await lockOpenShiftByStore(tenantId, storeId, tx);
      if (!shift) throw new AppError("An open shift is required to process returns", 409);
      const completedPayments = (
        await findPaymentsBySaleId(data.saleId, tenantId, storeId, tx)
      ).filter((payment) => payment.status === "COMPLETED");
      // amountPaid includes later payments, so subtract them to get the checkout amount.
      const laterPaid = completedPayments.reduce((sum, p) => sum + p.amount, 0);
      const cashPaid =
        (sale.paymentMethod === "CASH" ? sale.amountPaid - laterPaid : 0) +
        completedPayments
          .filter((payment) => payment.method === "CASH")
          .reduce((sum, payment) => sum + payment.amount, 0);
      const saleLines = await tx.orm.public.SaleLine.where({
        saleId: data.saleId,
        tenantId,
      }).all();
      const returned = new Map<string, bigint>();
      const refunded = new Map<string, number>();
      const returnedTax = new Map<string, number>();
      const persistedLines = persistedReturns.length
        ? await tx.orm.public.SaleReturnLine.where({ tenantId })
          .where((line) => line.saleReturnId.in(persistedReturns.map((item) => item.id))).all()
        : [];
      for (const item of persistedLines) {
        returned.set(
          item.saleLineId,
          (returned.get(item.saleLineId) ?? 0n) + toMilli(String(item.quantity)),
        );
        refunded.set(item.saleLineId, (refunded.get(item.saleLineId) ?? 0) + item.amount);
        returnedTax.set(item.saleLineId, (returnedTax.get(item.saleLineId) ?? 0) + item.taxAmount);
      }
      for (const row of legacyAuditRows) {
        const meta = row.metadata as {
          items?: {
            saleLineId: string;
            quantity: string | number;
            amount?: number;
            taxAmount?: number;
          }[];
        } | null;
        for (const item of meta?.items ?? []) {
          returned.set(
            item.saleLineId,
            (returned.get(item.saleLineId) ?? 0n) +
              toMilli(String(item.quantity)),
          );
          refunded.set(
            item.saleLineId,
            (refunded.get(item.saleLineId) ?? 0) + (item.amount ?? 0),
          );
          returnedTax.set(
            item.saleLineId,
            (returnedTax.get(item.saleLineId) ?? 0) + (item.taxAmount ?? 0),
          );
        }
      }
      // Re-derive cumulative tax from the total returned quantity. This keeps
      // legacy audit-only returns and new persisted returns on the same rounding boundary.
      for (const line of saleLines) {
        const returnedQuantity = returned.get(line.id) ?? 0n;
        const soldQuantity = toMilli(line.quantity);
        returnedTax.set(
          line.id,
          returnedQuantity >= soldQuantity
            ? line.taxAmount
            : Number((BigInt(line.taxAmount) * returnedQuantity) / soldQuantity),
        );
      }
      let refundAmount = 0;
      const processed = [];
      for (const item of data.items) {
        const line = saleLines.find(
          (candidate) => candidate.id === item.saleLineId,
        );
        const quantityMilli = toMilli(item.quantity);
        const lineQuantityMilli = line ? toMilli(line.quantity) : 0n;
        const previouslyReturned = returned.get(item.saleLineId) ?? 0n;
        if (
          !line ||
          previouslyReturned + quantityMilli > lineQuantityMilli
        )
          throw new AppError("Return quantity exceeds sold quantity", 400);
        const cumulativeQuantity = previouslyReturned + quantityMilli;
        const cumulativeRefund =
          cumulativeQuantity === lineQuantityMilli
            ? line.lineTotal
            : Number(
                (BigInt(line.lineTotal) * cumulativeQuantity) /
                  lineQuantityMilli,
              );
        const cumulativeTax =
          cumulativeQuantity === lineQuantityMilli
            ? line!.taxAmount
            : Number(
                (BigInt(line!.taxAmount) * cumulativeQuantity) /
                  lineQuantityMilli,
              );
        const amount =
          cumulativeRefund - (refunded.get(item.saleLineId) ?? 0);
        const taxAmount =
          cumulativeTax - (returnedTax.get(item.saleLineId) ?? 0);
        returned.set(item.saleLineId, cumulativeQuantity);
        refunded.set(item.saleLineId, cumulativeRefund);
        returnedTax.set(item.saleLineId, cumulativeTax);
        refundAmount += amount;
        processed.push({ ...item, amount, taxAmount });
      }
      const returnedProductIds = [...new Set(processed.map((item) =>
        saleLines.find((line) => line.id === item.saleLineId)!.productId,
      ))];
      const returnedProducts = returnedProductIds.length
        ? await tx.orm.public.Product.where({ tenantId })
          .where((product) => product.id.in(returnedProductIds)).all()
        : [];
      const returnedProductMap = new Map(returnedProducts.map((product) => [product.id, product]));
      const returnedUnitIds = [...new Set(returnedProducts.map((product) => product.unitId))];
      const returnedUnits = returnedUnitIds.length
        ? await tx.orm.public.Unit.where({ tenantId })
          .where((unit) => unit.id.in(returnedUnitIds)).all()
        : [];
      const returnedUnitMap = new Map(returnedUnits.map((unit) => [unit.id, unit]));
      const stockToRestore: { productId: string; quantityMilli: bigint }[] = [];
      for (const item of processed) {
        const line = saleLines.find((candidate) => candidate.id === item.saleLineId)!;
        const product = returnedProductMap.get(line.productId);
        if (!product) throw new AppError("Product is no longer available", 409);
        const unit = returnedUnitMap.get(product.unitId);
        if (!unit) throw new AppError(`Unit unavailable for ${line.productName}`, 409);
        if (!unit.allowDecimal && hasFraction(item.quantity)) {
          throw new AppError(
            `${line.productName} cannot have fractional return quantities`,
            400,
          );
        }
        if (product.trackStock)
          stockToRestore.push({ productId: line.productId, quantityMilli: toMilli(item.quantity) });
      }
      const previous = legacyAuditRows.reduce(
        (totals, row) => {
          const meta = row.metadata as {
            refundAmount?: number;
            cashRefundAmount?: number;
          } | null;
          totals.refund += meta?.refundAmount ?? 0;
          totals.cash += meta?.cashRefundAmount ?? 0;
          return totals;
        },
        { refund: 0, cash: 0 },
      );
      for (const item of persistedReturns) {
        previous.refund += item.refundAmount;
        previous.cash += item.cashRefundAmount;
      }
      const { cashRefundAmount, ledgerCreditAmount } = splitRefund({
        refundAmount,
        saleTotal: sale.total,
        amountPaid: sale.amountPaid,
        cashPaid,
        previousRefund: previous.refund,
        previousCashRefund: previous.cash,
        hasCustomer: Boolean(sale.customerId),
      });
      if (cashRefundAmount + ledgerCreditAmount !== refundAmount) {
        throw new AppError(
          "Refund exceeds the amount available through the original cash tender or customer credit",
          409,
        );
      }
      for (const movement of stockToRestore) {
        await restoreStock(tx, {
          tenantId,
          storeId,
          actorId,
          saleId: data.saleId,
          ...movement,
          reason: "SALE_RETURN",
        });
      }
      const metadata = {
        clientId: data.clientId,
        reason: data.reason,
        items: processed,
        refundAmount,
        cashRefundAmount,
      };
      const persistedReturn = await tx.orm.public.SaleReturn.create({
        tenantId,
        storeId,
        saleId: data.saleId,
        actorId,
        clientId: data.clientId,
        reason: data.reason,
        refundAmount,
        cashRefundAmount,
      });
      for (const item of processed) {
        await tx.orm.public.SaleReturnLine.create({
          tenantId,
          saleReturnId: persistedReturn.id,
          saleLineId: item.saleLineId,
          quantity: String(item.quantity),
          amount: item.amount,
          taxAmount: item.taxAmount,
        });
      }
      if (sale.customerId && ledgerCreditAmount > 0) {
        await createCustomerLedgerEntry({
          tenantId,
          storeId,
          customerId: sale.customerId,
          actorId,
          amount: -ledgerCreditAmount,
          sourceType: "SALE_RETURN",
          sourceId: data.saleId,
          clientRef: `return:${data.clientId}:customer-ledger`,
          note: "Sale return credit",
        }, tx);
      }
      if (metadata.cashRefundAmount > 0) {
        await createCashTransaction({
          tenantId,
          storeId,
          actorId,
          shiftId: shift.id,
          amount: -metadata.cashRefundAmount,
          method: "CASH",
          sourceType: "SALE_RETURN",
          sourceId: data.saleId,
          idempotencyKey: `return:${data.clientId}:cash-refund`,
          note: "Cash refund for sale return",
        }, tx);
      }
      await createAuditLog({
        tenantId,
        storeId,
        userId: actorId,
        deviceId: null,
        action: "sale.return",
        entityType: "SaleReturn",
        entityId: data.saleId,
        idempotencyKey: data.clientId,
        metadata,
        ipAddress: null,
      }, tx);
      const fullyReturned = saleLines.every(
        (line) => (returned.get(line.id) ?? 0n) >= toMilli(line.quantity),
      );
      const updated = await tx.orm.public.Sale.where({
        id: data.saleId,
        tenantId,
        storeId,
        status: sale.status,
      }).update({ status: fullyReturned ? "REFUNDED" : "PARTIALLY_REFUNDED" });
      if (!updated) throw new AppError("Sale changed concurrently", 409);
      await tx.orm.public.SyncChange.create({
        tenantId,
        storeId,
        entityType: "SALE",
        entityId: data.saleId,
        operation: "UPDATE",
        payload: { id: data.saleId, status: fullyReturned ? "REFUNDED" : "PARTIALLY_REFUNDED", updatedAt: new Date().toISOString() },
      });
      await createWebhookDeliveries(tx, tenantId, "refund.completed", {
        saleId: data.saleId,
        storeId,
        refundAmount,
        cashRefundAmount,
        status: fullyReturned ? "REFUNDED" : "PARTIALLY_REFUNDED",
        items: processed,
        createdAt: new Date().toISOString(),
      });
      return metadata;
    },
    { isolationLevel: "Serializable" },
  ));
