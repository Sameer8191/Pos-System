// ============================================
// Imports
// ============================================

import type { ReceiptData, ReceiptPrinterConfig } from "./print-types";

// ============================================
// Constants
// ============================================

const DEFAULT_PAPER_WIDTH = 80;

const DEFAULT_CURRENCY = "INR";

// ============================================
// Format Money
// ============================================

function formatMoney(amount: number): string {
  if (!Number.isSafeInteger(amount)) {
    throw new Error("Invalid monetary amount.");
  }

  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: DEFAULT_CURRENCY,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount / 100);
}

// ============================================
// Escape HTML
// ============================================

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };

    return entities[character] ?? character;
  });
}

// ============================================
// Receipt Styles
// ============================================

function getReceiptStyles(paperWidth: 58 | 80): string {
  return `
    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      padding: 4mm;
      width: ${paperWidth}mm;
      font-family: Arial, sans-serif;
      font-size: 11px;
      color: #000;
    }

    .receipt {
      width: 100%;
    }

    .center {
      text-align: center;
    }

    .right {
      text-align: right;
    }

    .bold {
      font-weight: bold;
    }

    .store-name {
      font-size: 16px;
      font-weight: bold;
    }

    .divider {
      border-top: 1px dashed #000;
      margin: 8px 0;
    }

    .row {
      display: flex;
      justify-content: space-between;
      gap: 5px;
      margin: 4px 0;
    }

    .item {
      margin: 7px 0;
    }

    .item-name {
      font-weight: bold;
      overflow-wrap: anywhere;
    }

    .item-details {
      display: flex;
      justify-content: space-between;
      gap: 5px;
      margin-top: 2px;
    }

    .total {
      font-size: 14px;
      font-weight: bold;
    }

    .footer {
      margin-top: 12px;
      text-align: center;
    }

    @page {
      size: ${paperWidth}mm auto;
      margin: 0;
    }

    @media print {
      body {
        padding: 2mm;
      }

      .no-print {
        display: none !important;
      }
    }
  `;
}

// ============================================
// Generate Receipt HTML
// ============================================

export function generateReceiptHtml(
  receipt: ReceiptData,
  config: ReceiptPrinterConfig,
): string {
  const paperWidth = config.paperWidth ?? DEFAULT_PAPER_WIDTH;

  const itemsHtml = receipt.items
    .map((item) => {
      const name = escapeHtml(item.name);
      const unit = escapeHtml(item.unit);

      return `
        <div class="item">
          <div class="item-name">${name}</div>

          <div class="item-details">
            <span>
              ${item.quantity} ${unit} ×
              ${formatMoney(item.unitPrice)}
            </span>

            <span>
              ${formatMoney(item.totalAmount)}
            </span>
          </div>

          ${
            item.discountAmount > 0
              ? `
                <div class="item-details">
                  <span>Discount</span>
                  <span>
                    -${formatMoney(item.discountAmount)}
                  </span>
                </div>
              `
              : ""
          }
        </div>
      `;
    })
    .join("");

  const paymentsHtml = receipt.paymentMethods
    .map((payment) => {
      return `
        <div class="row">
          <span>${escapeHtml(payment.method)}</span>
          <span>${formatMoney(payment.amount)}</span>
        </div>
      `;
    })
    .join("");

  const date = escapeHtml(
    new Date(receipt.invoiceDate).toLocaleString("en-IN"),
  );

  return `
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width" />

        <title>
          Receipt ${escapeHtml(receipt.invoiceNumber)}
        </title>

        <style>
          ${getReceiptStyles(paperWidth)}
        </style>
      </head>

      <body>
        <main class="receipt">

          <header class="center">
            <div class="store-name">
              ${escapeHtml(receipt.storeName)}
            </div>

            ${
              receipt.storeAddress
                ? `<div>${escapeHtml(receipt.storeAddress)}</div>`
                : ""
            }

            ${
              receipt.storePhone
                ? `<div>Phone: ${escapeHtml(receipt.storePhone)}</div>`
                : ""
            }

            ${
              config.showGstin && receipt.storeGstin
                ? `<div>GSTIN: ${escapeHtml(receipt.storeGstin)}</div>`
                : ""
            }
          </header>

          <div class="divider"></div>

          <div class="row">
            <span>Invoice</span>
            <span>${escapeHtml(receipt.invoiceNumber)}</span>
          </div>

          <div class="row">
            <span>Date</span>
            <span>${date}</span>
          </div>

          ${
            config.showCustomerDetails
              ? `
                ${
                  receipt.customerName
                    ? `
                      <div class="row">
                        <span>Customer</span>
                        <span>${escapeHtml(receipt.customerName)}</span>
                      </div>
                    `
                    : ""
                }

                ${
                  receipt.customerPhone
                    ? `
                      <div class="row">
                        <span>Phone</span>
                        <span>${escapeHtml(receipt.customerPhone)}</span>
                      </div>
                    `
                    : ""
                }
              `
              : ""
          }

          <div class="divider"></div>

          ${itemsHtml}

          <div class="divider"></div>

          <div class="row">
            <span>Subtotal</span>
            <span>${formatMoney(receipt.subtotal)}</span>
          </div>

          <div class="row">
            <span>Discount</span>
            <span>-${formatMoney(receipt.discountAmount)}</span>
          </div>

          ${
            config.showTaxBreakdown
              ? `
                <div class="row">
                  <span>Tax / GST</span>
                  <span>${formatMoney(receipt.taxAmount)}</span>
                </div>
              `
              : ""
          }

          <div class="divider"></div>

          <div class="row total">
            <span>Grand Total</span>
            <span>${formatMoney(receipt.grandTotal)}</span>
          </div>

          <div class="divider"></div>

          <div class="bold">Payment Details</div>

          ${paymentsHtml}

          <div class="row">
            <span>Amount Paid</span>
            <span>${formatMoney(receipt.amountPaid)}</span>
          </div>

          <div class="row">
            <span>Change</span>
            <span>${formatMoney(receipt.changeAmount)}</span>
          </div>

          ${
            receipt.footerMessage
              ? `
                <div class="divider"></div>
                <footer class="footer">
                  ${escapeHtml(receipt.footerMessage)}
                </footer>
              `
              : ""
          }

          <div class="footer">
            Thank you for shopping!
          </div>

        </main>
      </body>
    </html>
  `;
}

// ============================================
// Print Receipt
// ============================================

export function printReceipt(
  receipt: ReceiptData,
  config: ReceiptPrinterConfig,
): void {
  if (typeof window === "undefined") {
    throw new Error("Receipt printing is only available in the browser.");
  }

  const receiptHtml = generateReceiptHtml(receipt, config);

  const printWindow = window.open("", "_blank", "width=400,height=600");

  if (!printWindow) {
    throw new Error("Unable to open print window. Check popup settings.");
  }

  printWindow.document.open();
  printWindow.document.write(receiptHtml);
  printWindow.document.close();

  printWindow.onload = () => {
    printWindow.focus();
    printWindow.print();
  };
}
