import "server-only";

type ReceiptPdfInput = {
  storeName: string;
  storeAddress?: string | null;
  gstin?: string | null;
  invoiceNumber: string;
  date: Date;
  customerName?: string | null;
  items: {
    productName: string;
    quantity: string;
    unitPrice: number;
    lineTotal: number;
    taxAmount: number;
  }[];
  subtotal: number;
  discount: number;
  taxTotal: number;
  total: number;
  amountPaid: number;
};

const money = (paise: number) => `INR ${(paise / 100).toFixed(2)}`;
const clean = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "?")
    .replaceAll("\\", "\\\\")
    .replaceAll("(", "\\(")
    .replaceAll(")", "\\)");

/** Builds a compact one-page receipt PDF without a runtime native dependency. */
export const createReceiptPdf = (receipt: ReceiptPdfInput): Uint8Array => {
  const lines = [
    receipt.storeName,
    receipt.storeAddress ?? "",
    receipt.gstin ? `GSTIN: ${receipt.gstin}` : "",
    `Invoice: ${receipt.invoiceNumber}`,
    `Date: ${receipt.date.toISOString().slice(0, 10)}`,
    receipt.customerName ? `Customer: ${receipt.customerName}` : "",
    "",
    "Item                         Qty        Amount",
    ...receipt.items.map(
      (i) =>
        `${i.productName.slice(0, 26)}  ${i.quantity}  ${money(i.lineTotal)}`,
    ),
    "",
    `Subtotal: ${money(receipt.subtotal)}`,
    `Discount: ${money(receipt.discount)}`,
    `Tax: ${money(receipt.taxTotal)}`,
    `TOTAL: ${money(receipt.total)}`,
    `Paid: ${money(receipt.amountPaid)}`,
    "Thank you for shopping with us!",
  ];
  const commands = lines
    .map(
      (line, i) =>
        `BT /F1 ${i === 0 ? 18 : 10} Tf 48 ${790 - i * 22} Td (${clean(line)}) Tj ET`,
    )
    .join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${commands.length} >>\nstream\n${commands}\nendstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1))
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf);
};
