import "server-only";

import { getReceipt } from "@/src/server/services/sales/receipt.service";
import { getSalesReport } from "@/src/server/reports/sales-report";
import { getGstReport } from "@/src/server/reports/gst-report";
import { db } from "@/src/server/prisma/db";
import type { FieldInputTypes } from "@/src/server/prisma/contract.d";
import { sendTransactionalEmail } from "@/src/server/integrations/notifications/email.service";
import type { WorkerHandlers } from "./index";

const saveArtifact = async (
  tenantId: string,
  storeId: string,
  action: string,
  entityType: string,
  idempotencyKey: string,
  metadata: Record<string, unknown>,
) => {
  const existing = await db.orm.public.AuditLog.where({
    tenantId,
    storeId,
    action,
    idempotencyKey,
  }).first();
  if (existing) return { id: existing.id, created: false };

  const row = await db.orm.public.AuditLog.create({
    tenantId,
    storeId,
    action,
    entityType,
    entityId: idempotencyKey,
    idempotencyKey,
    metadata: metadata as FieldInputTypes["public"]["AuditLog"]["metadata"],
  });
  return { id: row.id, created: true };
};

const escapeCsv = (value: string | number | null) => {
  const text = value === null ? "" : String(value);
  return `"${text.replaceAll('"', '""')}"`;
};

const storeDateBounds = (date: string, timeZone: string) => {
  const [year, month, day] = date.split("-").map(Number);
  const midnight = (yearValue: number, monthValue: number, dayValue: number) => {
    const target = Date.UTC(yearValue, monthValue - 1, dayValue);
    let guess = target;
    const formatter = new Intl.DateTimeFormat("en", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    for (let attempt = 0; attempt < 3; attempt++) {
      const values = Object.fromEntries(formatter.formatToParts(new Date(guess)).map((part) => [part.type, part.value]));
      const observed = Date.UTC(
        Number(values.year), Number(values.month) - 1, Number(values.day),
        Number(values.hour), Number(values.minute), Number(values.second),
      );
      guess += target - observed;
    }
    return new Date(guess);
  };
  const from = midnight(year, month, day);
  const nextDate = new Date(Date.UTC(year, month - 1, day + 1));
  const to = midnight(nextDate.getUTCFullYear(), nextDate.getUTCMonth() + 1, nextDate.getUTCDate());
  return { from, to: new Date(to.getTime() - 1) };
};

/** Default handlers for jobs supported by the current schema and providers. */
export const handlers: WorkerHandlers = {
  async sendReceipt({ saleId, tenantId, storeId, channels }) {
    const receipt = await getReceipt(saleId, tenantId, storeId);
    if (!channels.includes("EMAIL")) {
      throw new Error("Only EMAIL receipt delivery is configured");
    }
    if (!receipt.sale.customerId) return;
    const customer = await db.orm.public.Customer.where({
      id: receipt.sale.customerId,
      tenantId,
    }).first();
    if (!customer?.email) return;

    const lines = receipt.items.map((item) =>
      `${item.productName} (${item.quantity}) — ${item.lineTotal} paise`,
    );
    await sendTransactionalEmail({
      to: customer.email,
      subject: `Receipt from ${receipt.store.name}`,
      text: [
        `Sale: ${receipt.sale.id}`,
        ...lines,
        `Total: ${receipt.sale.total} paise`,
        `Paid: ${receipt.sale.amountPaid} paise`,
      ].join("\n"),
    });
  },

  async lowStockAlert({ tenantId, storeId, productId }) {
    const balance = await db.orm.public.InventoryBalance.where({
      tenantId,
      storeId,
      productId,
    }).first();
    if (!balance || balance.reorderLevel === null || Number(balance.onHand) > Number(balance.reorderLevel)) {
      return { productId, status: "NOT_REQUIRED" };
    }

    const product = await db.orm.public.Product.where({ id: productId, tenantId }).first();
    const store = await db.orm.public.Store.where({ id: storeId, tenantId }).first();
    const assignments = await db.orm.public.UserStore.where({ tenantId, storeId, role: "MANAGER" }).all();
    const managerIds = assignments.map((assignment) => assignment.userId);
    const managers = managerIds.length
      ? await db.orm.public.User.where({ tenantId, isActive: true })
          .where((user) => user.id.in(managerIds)).all()
      : [];
    const recipients = [...new Set(managers.map((manager) => manager.email))];
    if (!product || !store || recipients.length === 0) {
      throw new Error("Low-stock alert has no active store manager email recipient");
    }

    await sendTransactionalEmail({
      to: recipients,
      subject: `Low stock: ${product.name} at ${store.name}`,
      text: `${product.name} (${product.sku}) has ${balance.onHand} in stock; reorder level is ${balance.reorderLevel}.`,
    });
    return { productId, status: "ALERT_SENT" };
  },

  async stockSnapshot({ tenantId, storeId, snapshotDate }) {
    const balances = await db.orm.public.InventoryBalance.where({ tenantId, storeId }).all();
    const artifact = await saveArtifact(
      tenantId,
      storeId,
      "inventory.snapshot",
      "InventorySnapshot",
      snapshotDate,
      { snapshotDate, balances: balances.map(({ productId, onHand, reorderLevel }) => ({ productId, onHand, reorderLevel })) },
    );
    return {
      storeId,
      snapshotDate,
      productCount: balances.length,
      status: artifact.created ? "CREATED" : "ALREADY_EXISTS",
    };
  },

  async dailySummary({ tenantId, storeId, summaryDate }) {
    const store = await db.orm.public.Store.where({ id: storeId, tenantId }).first();
    if (!store) throw new Error("Store not found for daily summary");
    const { from, to } = storeDateBounds(summaryDate, store.timezone);
    const report = await getSalesReport(tenantId, { storeId, from, to });
    const artifact = await saveArtifact(
      tenantId,
      storeId,
      "sales.daily_summary",
      "DailySummary",
      summaryDate,
      report as unknown as Record<string, unknown>,
    );
    return { storeId, summaryDate, status: artifact.created ? "GENERATED" : "ALREADY_EXISTS" };
  },

  async gstExport({ tenantId, storeId, fromDate, toDate, format }) {
    const store = await db.orm.public.Store.where({ id: storeId, tenantId }).first();
    if (!store) throw new Error("Store not found for GST export");
    const report = await getGstReport(tenantId, {
      storeId,
      from: storeDateBounds(fromDate, store.timezone).from,
      to: storeDateBounds(toDate, store.timezone).to,
    });
    const content = format === "JSON"
      ? JSON.stringify(report)
      : [
          "rateBps,salesTaxable,outputTax,purchaseTaxable,inputTax",
          ...report.byRate.map((row) => [row.rateBps, row.salesTaxable, row.outputTax, row.purchaseTaxable, row.inputTax].map(escapeCsv).join(",")),
        ].join("\n");
    const artifact = await saveArtifact(
      tenantId,
      storeId,
      "gst.export",
      "GstExport",
      `${fromDate}_${toDate}_${format}`,
      { fromDate, toDate, format, content },
    );
    return { storeId, fromDate, toDate, format, status: "GENERATED", exportId: artifact.id };
  },

  async webhookRetry({ deliveryId }) {
    // This app has no outbound webhook delivery model. Inbound Razorpay webhooks
    // are verified and processed synchronously by their route.
    return { deliveryId, status: "NOT_RETRYABLE" };
  },
};
