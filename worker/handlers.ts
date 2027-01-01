import "server-only";

import { getReceipt } from "@/src/server/services/sales/receipt.service";
import { getSalesReport } from "@/src/server/reports/sales-report";
import { getGstReport } from "@/src/server/reports/gst-report";
import { db } from "@/src/server/prisma/db";
import type { FieldInputTypes } from "@/src/server/prisma/contract.d";
import { sendTransactionalEmail } from "@/src/server/integrations/notifications/email.service";
import { sendReceiptSms } from "@/src/server/integrations/notifications/sms.service";
import { sendReceiptWhatsApp } from "@/src/server/integrations/notifications/whatsapp.service";
import { deliverWebhook } from "@/src/server/services/webhooks/webhook-delivery.service";
import { createGstWorkbook } from "@/src/server/integrations/reports/xlsx.service";
import { createReceiptPdf } from "@/src/server/integrations/reports/receipt-pdf.service";
import { getTenantWhatsAppConfig } from "@/src/server/integrations/notifications/whatsapp-config";
import type { WorkerHandlers } from "./index";

type ReceiptChannel = "EMAIL" | "SMS" | "WHATSAPP";
const formatRupees = (paise: number) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(paise / 100);

const deliverReceiptChannel = async (
  channel: ReceiptChannel,
  context: {
    tenantId: string;
    storeId: string;
    saleId: string;
    invoiceNumber: string;
    customer: { name: string; email: string | null; phone: string | null; whatsappReceiptOptIn: boolean };
    storeName: string;
    total: number;
    paid: number;
    lines: string[];
  },
) => {
  let delivery = await db.orm.public.ReceiptChannelDelivery.where({
    tenantId: context.tenantId, saleId: context.saleId, channel,
  }).first();
  if (delivery?.status === "SENT" || delivery?.status === "DELIVERED") return;
  const attempts = (delivery?.attempts ?? 0) + 1;
  if (delivery) {
    delivery = await db.orm.public.ReceiptChannelDelivery.whereUnique({ id: delivery.id, tenantId: context.tenantId }).update({
      status: "PENDING", attempts, lastError: null, failedAt: null, deliveredAt: null,
    }) ?? delivery;
  } else {
    delivery = await db.orm.public.ReceiptChannelDelivery.create({
      tenantId: context.tenantId,
      storeId: context.storeId,
      saleId: context.saleId,
      channel,
      status: "PENDING",
      attempts,
    });
  }

  try {
    let providerMessageId: string | undefined;
    if (channel === "EMAIL") {
      if (!context.customer.email) throw new Error("Customer email address is missing");
      const sent = await sendTransactionalEmail({
        to: context.customer.email,
        subject: `Receipt from ${context.storeName}`,
        text: [`Invoice: ${context.invoiceNumber}`, ...context.lines, `Total: ${formatRupees(context.total)}`, `Paid: ${formatRupees(context.paid)}`].join("\n"),
      });
      providerMessageId = sent.messageId;
    } else if (channel === "SMS") {
      if (!context.customer.phone) throw new Error("Customer mobile number is missing");
      const sent = await sendReceiptSms({
        to: context.customer.phone,
        customerName: context.customer.name,
        storeName: context.storeName,
        saleId: context.invoiceNumber,
        totalPaise: context.total,
        paidPaise: context.paid,
      });
      providerMessageId = sent.messageId;
    } else {
      if (!context.customer.phone) throw new Error("Customer mobile number is missing");
      if (!context.customer.whatsappReceiptOptIn) throw new Error("Customer has not opted in to WhatsApp receipts");
      const receipt = await getReceipt(context.saleId, context.tenantId, context.storeId);
      const invoicePdf = createReceiptPdf({
        storeName: receipt.store.name, storeAddress: [receipt.store.addressLine1, receipt.store.addressLine2, receipt.store.city, receipt.store.state, receipt.store.pincode].filter(Boolean).join(", "),
        gstin: receipt.store.gstin, invoiceNumber: receipt.sale.invoiceNumber ?? receipt.sale.id, date: receipt.sale.createdAt,
        customerName: context.customer.name, items: receipt.items.map((item) => ({ productName: item.productName, quantity: String(item.quantity), unitPrice: item.unitPrice, lineTotal: item.lineTotal, taxAmount: item.taxAmount })),
        subtotal: receipt.sale.subtotal, discount: receipt.sale.discount, taxTotal: receipt.sale.taxTotal, total: receipt.sale.total, amountPaid: receipt.sale.amountPaid,
      });
      const sent = await sendReceiptWhatsApp({
        to: context.customer.phone,
        storeName: context.storeName,
        saleId: context.saleId,
        totalPaise: context.total,
        paidPaise: context.paid,
        invoicePdf,
        invoiceFileName: `${receipt.sale.invoiceNumber ?? receipt.sale.id}.pdf`,
        config: await getTenantWhatsAppConfig(context.tenantId),
      });
      providerMessageId = sent.messageId;
    }
    await db.orm.public.ReceiptChannelDelivery.whereUnique({ id: delivery.id, tenantId: context.tenantId }).update({
      status: "SENT", providerMessageId: providerMessageId ?? null, lastError: null, sentAt: new Date(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Receipt delivery failed";
    await db.orm.public.ReceiptChannelDelivery.whereUnique({ id: delivery.id, tenantId: context.tenantId }).update({
      status: "FAILED", lastError: message, failedAt: new Date(),
    });
    throw new Error(`${channel}: ${message}`);
  }
};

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
    if (!receipt.sale.customerId) return;
    const customer = await db.orm.public.Customer.where({
      id: receipt.sale.customerId,
      tenantId,
    }).first();
    if (!customer) throw new Error("Receipt customer was not found");

    const lines = receipt.items.map((item) =>
      `${item.productName} (${item.quantity}) — ${formatRupees(item.lineTotal)}`,
    );
    const failures: string[] = [];
    const availableChannels = channels.filter((channel) =>
      channel === "EMAIL" ? Boolean(customer.email) : channel === "SMS" ? Boolean(customer.phone) : Boolean(customer.phone && customer.whatsappReceiptOptIn),
    );
    for (const channel of availableChannels) {
      try {
        await deliverReceiptChannel(channel, {
          tenantId,
          storeId,
          saleId,
          invoiceNumber: receipt.sale.invoiceNumber ?? saleId,
          customer,
          storeName: receipt.store.name,
          total: receipt.sale.total,
          paid: receipt.sale.amountPaid,
          lines,
        });
      } catch (error) {
        failures.push(error instanceof Error ? error.message : `${channel} failed`);
      }
    }
    if (failures.length) throw new Error(`Receipt delivery failed: ${failures.join("; ")}`);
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

  async gstExport({ tenantId, storeId, fromDate, toDate, format, requestId }) {
    const store = await db.orm.public.Store.where({ id: storeId, tenantId }).first();
    if (!store) throw new Error("Store not found for GST export");
    const report = await getGstReport(tenantId, {
      storeId,
      from: storeDateBounds(fromDate, store.timezone).from,
      to: storeDateBounds(toDate, store.timezone).to,
    });
    if (format === "XLSX") {
      const content = await createGstWorkbook(report, { fromDate, toDate });
      let file = await db.orm.public.GstExportArtifact.where({ tenantId, storeId, fromDate, toDate, format }).first();
      if (!file) {
        file = await db.orm.public.GstExportArtifact.create({ tenantId, storeId, fromDate, toDate, format, content });
      } else {
        file = await db.orm.public.GstExportArtifact.whereUnique({ id: file.id, tenantId, storeId }).update({ content }) ?? file;
      }
      const audit = await saveArtifact(
        tenantId,
        storeId,
        "gst.export",
        "GstExport",
        `${fromDate}_${toDate}_${format}_${requestId}`,
        { fromDate, toDate, format, artifactId: file.id, fileName: `gst-${fromDate}-${toDate}.xlsx` },
      );
      return {
        storeId, fromDate, toDate, format, status: "GENERATED", exportId: audit.id,
        downloadUrl: `/api/reports/gst/exports/${audit.id}?storeId=${encodeURIComponent(storeId)}`,
      };
    }
    const content = format === "JSON"
      ? JSON.stringify(report)
      : [
          "recordType,creditNoteNumber,issuedAt,rateBps,salesTaxable,outputTax,purchaseTaxable,inputTax",
          ...report.byRate.map((row) => ["RATE", "", "", row.rateBps, row.salesTaxable, row.outputTax, row.purchaseTaxable, row.inputTax].map(escapeCsv).join(",")),
          "recordType,hsnCode,rateBps,taxableAmount,cgstAmount,sgstAmount,igstAmount",
          ...report.salesByHsn.map((row) => ["SALES_HSN", row.hsnCode ?? "", row.rateBps, row.taxableAmount, row.cgstAmount, row.sgstAmount, row.igstAmount].map(escapeCsv).join(",")),
          ...report.creditNotes.map((row) => ["CREDIT_NOTE", row.creditNoteNumber ?? "", row.issuedAt.toISOString(), "", -row.taxableAmount, -row.taxAmount, "", ""].map(escapeCsv).join(",")),
        ].join("\n");
    const artifact = await saveArtifact(
      tenantId,
      storeId,
      "gst.export",
      "GstExport",
      `${fromDate}_${toDate}_${format}_${requestId}`,
      { fromDate, toDate, format, content },
    );
    return { storeId, fromDate, toDate, format, status: "GENERATED", exportId: artifact.id };
  },

  async webhookRetry({ tenantId, deliveryId }) {
    return deliverWebhook(tenantId, deliveryId);
  },
};
