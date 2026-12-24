import "server-only";
import { normalizeIndianMobile } from "./phone";

type ReceiptWhatsApp = {
  to: string;
  storeName: string;
  saleId: string;
  totalPaise: number;
  paidPaise: number;
  invoicePdf?: Uint8Array;
  invoiceFileName?: string;
  config?: { accessToken: string; phoneNumberId: string; templateName: string; templateLanguage: string; apiVersion: string };
};

const rupees = (paise: number) => (paise / 100).toFixed(2);

/** Sends a Meta approved utility template through WhatsApp Cloud API. */
export const sendReceiptWhatsApp = async (message: ReceiptWhatsApp): Promise<{ messageId: string }> => {
  const accessToken = message.config?.accessToken ?? process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = message.config?.phoneNumberId ?? process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const templateName = message.config?.templateName ?? process.env.WHATSAPP_RECEIPT_TEMPLATE_NAME?.trim();
  const language = message.config?.templateLanguage ?? process.env.WHATSAPP_RECEIPT_TEMPLATE_LANGUAGE?.trim() ?? "en";
  const apiVersion = message.config?.apiVersion ?? process.env.WHATSAPP_API_VERSION?.trim() ?? "v27.0";
  if (!accessToken || !phoneNumberId || !templateName) throw new Error("WhatsApp receipt delivery is not configured");
  if (!/^v\d+\.\d+$/.test(apiVersion)) throw new Error("WHATSAPP_API_VERSION is invalid");

  let documentId: string | undefined;
  if (message.invoicePdf) {
    const form = new FormData();
    form.set("messaging_product", "whatsapp");
    form.set("type", "application/pdf");
    form.set("file", new Blob([message.invoicePdf as BlobPart], { type: "application/pdf" }), message.invoiceFileName ?? "receipt.pdf");
    const upload = await fetch(`https://graph.facebook.com/${apiVersion}/${encodeURIComponent(phoneNumberId)}/media`, {
      method: "POST", headers: { authorization: `Bearer ${accessToken}` }, body: form, signal: AbortSignal.timeout(15_000),
    });
    const uploaded = await upload.json().catch(() => ({})) as { id?: string };
    if (!upload.ok || !uploaded.id) throw new Error("Meta rejected the WhatsApp receipt PDF");
    documentId = uploaded.id;
  }
  const response = await fetch(`https://graph.facebook.com/${apiVersion}/${encodeURIComponent(phoneNumberId)}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: normalizeIndianMobile(message.to),
      type: "template",
      template: {
        name: templateName,
        language: { code: language },
        components: [
          ...(documentId ? [{ type: "header", parameters: [{ type: "document", document: { id: documentId, filename: message.invoiceFileName ?? "receipt.pdf" } }] }] : []),
          {
          type: "body",
          parameters: [message.storeName, message.saleId, rupees(message.totalPaise), rupees(message.paidPaise)]
            .map((text) => ({ type: "text", text })),
          },
        ],
      },
    }),
  });
  const result = await response.json().catch(() => ({})) as { messages?: { id?: string }[] };
  const messageId = result.messages?.[0]?.id;
  if (!response.ok || !messageId) throw new Error("Meta rejected the WhatsApp receipt message");
  return { messageId };
};
