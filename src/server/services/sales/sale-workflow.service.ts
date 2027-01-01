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
} from "../../repositories/sales/payment.repo";
import { withDbRetry } from "../../utils/db-retry";
import { getFinancialYear } from "../../lib/date";
import { recordMovements, type MovementInput } from "../inventory/inventory.service";
import { lockOpenShiftByStore } from "../../repositories/operations/shift.repo";
import { createWebhookDeliveries } from "../webhooks/webhook.service";
import { assertCustomerCreditLimit } from "./customer-credit.service";
import { reserveInvoiceNumber, resolveActiveTerminal } from "./invoice.service";

const getCompletedSalePayments = async (
  tx: Tx,
  sale: { id: string; tenantId: string; storeId: string; amountPaid: number; paymentMethod: string },
) => {
  const payments = await tx.orm.public.Payment.where({
    tenantId: sale.tenantId,
    storeId: sale.storeId,
    saleId: sale.id,
    status: "COMPLETED",
  }).orderBy([(payment) => payment.createdAt.asc(), (payment) => payment.id.asc()]).all();
  const recorded = payments.reduce((sum, payment) => sum + payment.amount, 0);
  const missing = sale.amountPaid - recorded;
  if (missing > 0 && sale.paymentMethod !== "CREDIT") {
    const legacyPayment = await tx.orm.public.Payment.create({
      clientId: `sale:${sale.id}:legacy-payment-recovery`,
      tenantId: sale.tenantId,
      storeId: sale.storeId,
      saleId: sale.id,
      terminalId: null,
      method: sale.paymentMethod as "CASH" | "CARD" | "UPI" | "WALLET" | "OTHER",
      amount: missing,
      tendered: sale.paymentMethod === "CASH" ? missing : null,
      reference: "",
    });
    payments.push(legacyPayment);
  }
  return payments;
};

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
  terminalId?: string,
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
      const terminal = await resolveActiveTerminal(tx, storeId, terminalId);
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
      if (paymentMethod === "CREDIT" && sale.customerId) {
        await assertCustomerCreditLimit(tx, tenantId, sale.customerId, sale.total);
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
        }, tenantId, storeId, terminal.id, tx);
      }
      let updated = await tx.orm.public.Sale.where({
        id: saleId,
        tenantId,
        storeId,
        status: "HELD",
      }).update({
        status: "COMPLETED",
        paymentMethod,
        amountPaid,
        shiftId: shift.id,
        createdAt: new Date(),
      });
      if (!updated) {
        throw new AppError("Held sale changed concurrently", 409);
      }
      const invoiceNumber = await reserveInvoiceNumber(tx, terminal.id, storeId, tenantId, new Date());
      const invoiceAssigned = await tx.orm.public.Sale.where({ id: saleId, tenantId, storeId, invoiceNumber: null }).update({ invoiceNumber });
      if (!invoiceAssigned) throw new AppError("Invoice assignment changed concurrently", 409);
      updated = { ...updated, invoiceNumber };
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
      const saleItems = lines.map((line) => ({
        productId: line.productId,
        productName: line.productName,
        sku: line.sku,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        taxRateBps: line.taxRateBps,
        taxInclusive: line.taxInclusive,
        hsnCode: line.hsnCode,
        purchaseCost: line.purchaseCost,
        discountAmount: line.discountAmount,
        taxAmount: line.taxAmount,
        cgstAmount: line.cgstAmount,
        sgstAmount: line.sgstAmount,
        igstAmount: line.igstAmount,
        lineTotal: line.lineTotal,
      }));
      await tx.orm.public.SyncChange.create({
        tenantId,
        storeId,
        entityType: "SALE",
        entityId: saleId,
        operation: "UPSERT",
        payload: {
          id: saleId, tenantId, storeId, invoiceNumber: updated.invoiceNumber,
          items: saleItems, subtotal: updated.subtotal, discount: updated.discount,
          taxAmount: updated.taxTotal, totalAmount: updated.total,
          status: "COMPLETED", createdAt: updated.createdAt.getTime(), syncedAt: Date.now(),
        },
      });
      await createWebhookDeliveries(tx, tenantId, "sale.created", {
        id: saleId, tenantId, storeId, status: "COMPLETED", total: updated.total,
        amountPaid: updated.amountPaid, createdAt: updated.createdAt.toISOString(), items: saleItems,
      });
      return { ...updated, items: saleItems };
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
      const completedPayments = sale.status === "COMPLETED"
        ? await getCompletedSalePayments(tx, sale)
        : [];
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
        const previousRefunds = await tx.orm.public.PaymentRefund.where({
          tenantId,
          storeId,
          saleId,
        }).all();
        const refundedByPayment = new Map<string, number>();
        for (const refund of previousRefunds) {
          refundedByPayment.set(
            refund.paymentId,
            (refundedByPayment.get(refund.paymentId) ?? 0) + refund.amount,
          );
        }
        for (const payment of completedPayments) {
          const refundAmount = Math.max(0, payment.amount - (refundedByPayment.get(payment.id) ?? 0));
          if (refundAmount === 0) continue;
          const cash = payment.method === "CASH";
          if (cash) {
            await createCashTransaction({
              tenantId,
              storeId,
              actorId,
              shiftId: shift.id,
              amount: -refundAmount,
              method: "CASH",
              sourceType: "PAYMENT_VOID",
              sourceId: payment.id,
              idempotencyKey: `sale-void:${saleId}:payment:${payment.id}:cash-reversal`,
              note: "Reverse cash payment for voided sale",
            }, tx);
          }
          await tx.orm.public.PaymentRefund.create({
            tenantId,
            storeId,
            saleId,
            paymentId: payment.id,
            amount: refundAmount,
            method: payment.method,
            status: cash ? "COMPLETED" : "PENDING",
            sourceType: "SALE_VOID",
            sourceId: saleId,
            clientRef: `sale-void:${saleId}:payment:${payment.id}:refund`,
            reference: payment.reference || null,
            confirmedAt: cash ? new Date() : null,
            confirmedById: cash ? actorId : null,
          });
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
        for (const payment of completedPayments) {
          if (!payment.clientId.startsWith("customer-payment:")) continue;
          await createCustomerLedgerEntry({
            tenantId, storeId, customerId: sale.customerId, actorId,
            amount: payment.amount, sourceType: "SALE_VOID", sourceId: saleId,
            clientRef: `sale-void:${saleId}:allocation:${payment.id}`,
            note: "Reverse customer payment applied to voided sale",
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
      const completedPayments = await getCompletedSalePayments(tx, sale);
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
      const priorPaymentRefunds = await tx.orm.public.PaymentRefund.where({
        tenantId,
        storeId,
        saleId: data.saleId,
        sourceType: "SALE_RETURN",
      }).all();
      const refundedByPayment = new Map<string, number>();
      const refundedByReturn = new Map<string, number>();
      for (const refund of priorPaymentRefunds) {
        refundedByPayment.set(refund.paymentId, (refundedByPayment.get(refund.paymentId) ?? 0) + refund.amount);
        refundedByReturn.set(refund.sourceId, (refundedByReturn.get(refund.sourceId) ?? 0) + refund.amount);
      }
      const priorCustomerCredit = legacyAuditRows.reduce((sum, row) => {
        const metadata = row.metadata as { refundAmount?: number; cashRefundAmount?: number } | null;
        return sum + Math.max(0, (metadata?.refundAmount ?? 0) - (metadata?.cashRefundAmount ?? 0));
      }, 0) + persistedReturns.reduce(
        (sum, item) => sum + Math.max(0, item.refundAmount - (refundedByReturn.get(item.id) ?? 0)),
        0,
      );
      const unpaidBalance = sale.customerId
        ? Math.max(0, sale.total - sale.amountPaid - priorCustomerCredit)
        : 0;
      const ledgerCreditAmount = Math.min(refundAmount, unpaidBalance);
      let tenderRefundRemaining = refundAmount - ledgerCreditAmount;
      const tenderRefunds: { payment: (typeof completedPayments)[number]; amount: number }[] = [];
      for (const payment of completedPayments) {
        if (tenderRefundRemaining <= 0) break;
        const available = Math.max(0, payment.amount - (refundedByPayment.get(payment.id) ?? 0));
        const amount = Math.min(available, tenderRefundRemaining);
        if (amount > 0) tenderRefunds.push({ payment, amount });
        tenderRefundRemaining -= amount;
      }
      if (tenderRefundRemaining > 0) {
        throw new AppError("Refund exceeds the amount paid and customer credit available", 409);
      }
      const cashRefundAmount = tenderRefunds
        .filter(({ payment }) => payment.method === "CASH")
        .reduce((sum, item) => sum + item.amount, 0);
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
        ledgerCreditAmount,
        refunds: [] as { id: string; method: string; amount: number; status: string; reference: string | null }[],
        creditNoteNumber: null as string | null,
      };
      const persistedReturn = await tx.orm.public.SaleReturn.create({
        tenantId,
        storeId,
        saleId: data.saleId,
        actorId,
        clientId: data.clientId,
        reason: data.reason,
        creditNoteNumber: null,
        refundAmount,
        cashRefundAmount,
      });
      const store = await tx.orm.public.Store.where({ id: storeId, tenantId }).first();
      if (!store) throw new AppError("Store not found", 404);
      const storeCode = store.code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) || "STR";
      const financialYear = getFinancialYear(persistedReturn.createdAt, store.timezone);
      const sequence = await tx.orm.public.CreditNoteSequence.whereUnique({ storeId, financialYear }).first();
      let nextCreditNoteNumber: number;
      if (!sequence) {
        await tx.orm.public.CreditNoteSequence.create({ storeId, tenantId, financialYear, lastNumber: 1 });
        nextCreditNoteNumber = 1;
      } else {
        nextCreditNoteNumber = sequence.lastNumber + 1;
        const advanced = await tx.orm.public.CreditNoteSequence.where({ id: sequence.id, lastNumber: sequence.lastNumber }).update({ lastNumber: nextCreditNoteNumber });
        if (!advanced) throw new AppError("Credit note sequence changed concurrently", 409);
      }
      if (nextCreditNoteNumber > 999999) throw new AppError("Credit note sequence is exhausted for this financial year", 409);
      const creditNoteNumber = `CN${financialYear.replace("-", "").slice(-4)}${storeCode}-${String(nextCreditNoteNumber).padStart(6, "0")}`;
      const numberedReturn = await tx.orm.public.SaleReturn.whereUnique({ id: persistedReturn.id, tenantId }).update({ creditNoteNumber });
      if (!numberedReturn) throw new AppError("Credit note assignment failed", 409);
      metadata.creditNoteNumber = creditNoteNumber;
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
      for (const { payment, amount } of tenderRefunds) {
        const cash = payment.method === "CASH";
        const refund = await tx.orm.public.PaymentRefund.create({
          tenantId,
          storeId,
          saleId: data.saleId,
          paymentId: payment.id,
          amount,
          method: payment.method,
          status: cash ? "COMPLETED" : "PENDING",
          sourceType: "SALE_RETURN",
          sourceId: persistedReturn.id,
          clientRef: `return:${data.clientId}:payment:${payment.id}`,
          reference: payment.reference || null,
          confirmedAt: cash ? new Date() : null,
          confirmedById: cash ? actorId : null,
        });
        metadata.refunds.push({
          id: refund.id,
          method: refund.method,
          amount: refund.amount,
          status: refund.status,
          reference: refund.reference,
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
