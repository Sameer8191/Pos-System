import "server-only";
import { db, type Tx } from "../prisma/db";
import AppError from "../utils/error";
import { fromMilli, hasFraction, toMilli } from "../utils/decimal";
import type { CreateReturnInput } from "../validators/sales/return.schema";

const restoreStock = async (
  tx: Tx,
  input: {
    tenantId: string;
    storeId: string;
    actorId: string;
    saleId: string;
    productId: string;
    quantityMilli: bigint;
    reason: "SALE_RETURN" | "MANUAL_ADJUSTMENT";
  },
) => {
  const balance = await tx.orm.public.InventoryBalance.where({
    tenantId: input.tenantId,
    storeId: input.storeId,
    productId: input.productId,
  }).first();
  const oldMilli = balance ? toMilli(balance.onHand) : 0n;
  const delta = input.quantityMilli;
  if (balance) {
    await tx.orm.public.InventoryBalance.whereUnique({ id: balance.id }).update(
      {
        onHand: fromMilli(oldMilli + delta),
      },
    );
  } else {
    await tx.orm.public.InventoryBalance.create({
      tenantId: input.tenantId,
      storeId: input.storeId,
      productId: input.productId,
      onHand: fromMilli(delta),
    });
  }
  await tx.orm.public.StockLedger.create({
    tenantId: input.tenantId,
    storeId: input.storeId,
    productId: input.productId,
    actorId: input.actorId,
    saleId: input.saleId,
    quantityDelta: fromMilli(delta),
    reason: input.reason,
    note: input.reason === "SALE_RETURN" ? "Sale return" : "Voided sale",
  });
};

export const resumeSale = async (
  saleId: string,
  tenantId: string,
  storeId: string,
  actorId: string,
  paymentMethod: "CASH" | "CARD" | "UPI" | "CREDIT" | "WALLET" | "OTHER",
  amountPaid: number,
) =>
  db.transaction(
    async (tx) => {
      const sale = await tx.orm.public.Sale.where({
        id: saleId,
        tenantId,
        storeId,
      }).first();
      if (!sale || sale.status !== "HELD")
        throw new AppError("Held sale not found", 404);
      if (
        amountPaid > sale.total ||
        (paymentMethod !== "CREDIT" && amountPaid !== sale.total)
      ) {
        throw new AppError("Payment does not match the sale balance", 400);
      }
      const lines = await tx.orm.public.SaleLine.where({
        saleId,
        tenantId,
      }).all();
      for (const line of lines) {
        const product = await tx.orm.public.Product.where({
          id: line.productId,
          tenantId,
        }).first();
        if (!product?.trackStock) continue;
        const unit = await tx.orm.public.Unit.where({
          id: product.unitId,
          tenantId,
        }).first();
        if (!unit) throw new AppError(`Unit unavailable for ${line.productName}`, 409);
        if (!unit.allowDecimal && hasFraction(line.quantity)) {
          throw new AppError(
            `${line.productName} cannot have fractional quantities`,
            409,
          );
        }
        const balance = await tx.orm.public.InventoryBalance.where({
          tenantId,
          storeId,
          productId: line.productId,
        }).first();
        if (
          !balance ||
          toMilli(balance.onHand) < toMilli(line.quantity)
        ) {
          throw new AppError(`Insufficient stock for ${line.productName}`, 409);
        }
        await tx.orm.public.InventoryBalance.whereUnique({
          id: balance.id,
        }).update({
          onHand: fromMilli(
            toMilli(balance.onHand) - toMilli(line.quantity),
          ),
        });
        await tx.orm.public.StockLedger.create({
          tenantId,
          storeId,
          productId: line.productId,
          actorId,
          saleId,
          quantityDelta: fromMilli(-toMilli(line.quantity)),
          reason: "SALE",
          note: "Resumed held sale",
        });
      }
      return tx.orm.public.Sale.where({
        id: saleId,
        tenantId,
        storeId,
        status: "HELD",
      }).update({
        status: "COMPLETED",
        paymentMethod,
        amountPaid,
      });
    },
    { isolationLevel: "Serializable" },
  );

export const voidSale = async (
  saleId: string,
  tenantId: string,
  storeId: string,
  actorId: string,
  reason: string,
) =>
  db.transaction(
    async (tx) => {
      const sale = await tx.orm.public.Sale.where({
        id: saleId,
        tenantId,
        storeId,
      }).first();
      if (!sale || !["COMPLETED", "HELD"].includes(String(sale.status)))
        throw new AppError("Sale cannot be voided", 409);
      if (sale.status === "COMPLETED") {
        const completedPayments = await tx.orm.public.Payment.where({
          tenantId,
          storeId,
          saleId,
          status: "COMPLETED",
        }).all();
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
              reason: "MANUAL_ADJUSTMENT",
            });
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
            await tx.orm.public.CustomerLedgerEntry.create({
              tenantId,
              storeId,
              customerId: sale.customerId,
              actorId,
              amount: -entry.amount,
              sourceType: "SALE_VOID",
              sourceId: saleId,
              clientRef: `sale-void:${saleId}:customer:${entry.id}`,
              note: "Reverse customer ledger entry for voided sale",
            });
          }
        }
        if (sale.paymentMethod === "CASH" && sale.amountPaid > 0) {
          await tx.orm.public.CashTransaction.create({
            tenantId,
            storeId,
            actorId,
            amount: -sale.amountPaid,
            method: "CASH",
            sourceType: "SALE_VOID",
            sourceId: saleId,
            idempotencyKey: `sale-void:${saleId}:initial-cash-reversal`,
            note: "Reverse cash received at sale void",
          });
        }
        for (const payment of completedPayments) {
          if (payment.method !== "CASH") continue;
          await tx.orm.public.CashTransaction.create({
            tenantId,
            storeId,
            actorId,
            amount: -payment.amount,
            method: "CASH",
            sourceType: "PAYMENT_VOID",
            sourceId: payment.id,
            idempotencyKey: `sale-void:${saleId}:payment:${payment.id}:cash-reversal`,
            note: "Reverse cash payment for voided sale",
          });
        }
        await tx.orm.public.Payment.where({
          tenantId,
          storeId,
          saleId,
          status: "COMPLETED",
        }).update({ status: "VOIDED", voidedAt: new Date() });
      }
      const updated = await tx.orm.public.Sale.where({
        id: saleId,
        tenantId,
        storeId,
      }).update({ status: "VOID" });
      await tx.orm.public.AuditLog.create({
        tenantId,
        storeId,
        userId: actorId,
        deviceId: null,
        action: "sale.void",
        entityType: "Sale",
        entityId: saleId,
        metadata: { reason, priorStatus: sale.status },
        ipAddress: null,
      });
      return updated;
    },
    { isolationLevel: "Serializable" },
  );

export const returnSaleItems = async (
  data: CreateReturnInput,
  tenantId: string,
  storeId: string,
  actorId: string,
) =>
  db.transaction(
    async (tx) => {
      const sale = await tx.orm.public.Sale.where({
        id: data.saleId,
        tenantId,
        storeId,
      }).first();
      if (
        !sale ||
        !["COMPLETED", "PARTIALLY_REFUNDED"].includes(String(sale.status))
      )
        throw new AppError("Sale cannot be returned", 409);
      const auditRows = await tx.orm.public.AuditLog.where({
        tenantId,
        storeId,
        entityType: "SaleReturn",
        entityId: data.saleId,
      }).all();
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
      const saleLines = await tx.orm.public.SaleLine.where({
        saleId: data.saleId,
        tenantId,
      }).all();
      const returned = new Map<string, bigint>();
      const refunded = new Map<string, number>();
      for (const row of auditRows) {
        const meta = row.metadata as {
          items?: {
            saleLineId: string;
            quantity: string | number;
            amount?: number;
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
        }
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
        const amount =
          cumulativeRefund - (refunded.get(item.saleLineId) ?? 0);
        returned.set(item.saleLineId, cumulativeQuantity);
        refunded.set(item.saleLineId, cumulativeRefund);
        refundAmount += amount;
        const product = await tx.orm.public.Product.where({
          id: line.productId,
          tenantId,
        }).first();
        if (!product) throw new AppError("Product is no longer available", 409);
        const unit = await tx.orm.public.Unit.where({
          id: product.unitId,
          tenantId,
        }).first();
        if (!unit) throw new AppError(`Unit unavailable for ${line.productName}`, 409);
        if (!unit.allowDecimal && hasFraction(item.quantity)) {
          throw new AppError(
            `${line.productName} cannot have fractional return quantities`,
            400,
          );
        }
        if (product?.trackStock)
          await restoreStock(tx, {
            tenantId,
            storeId,
            actorId,
            saleId: data.saleId,
            productId: line.productId,
            quantityMilli,
            reason: "SALE_RETURN",
          });
        processed.push({ ...item, amount });
      }
      const metadata = {
        clientId: data.clientId,
        reason: data.reason,
        items: processed,
        refundAmount,
      };
      if (sale.customerId && refundAmount > 0) {
        await tx.orm.public.CustomerLedgerEntry.create({
          tenantId,
          storeId,
          customerId: sale.customerId,
          actorId,
          amount: -refundAmount,
          sourceType: "SALE_RETURN",
          sourceId: data.saleId,
          clientRef: `return:${data.clientId}:customer-ledger`,
          note: "Sale return credit",
        });
      }
      await tx.orm.public.AuditLog.create({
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
      });
      const fullyReturned = saleLines.every(
        (line) => (returned.get(line.id) ?? 0n) >= toMilli(line.quantity),
      );
      await tx.orm.public.Sale.where({
        id: data.saleId,
        tenantId,
        storeId,
      }).update({ status: fullyReturned ? "REFUNDED" : "PARTIALLY_REFUNDED" });
      return metadata;
    },
    { isolationLevel: "Serializable" },
  );
