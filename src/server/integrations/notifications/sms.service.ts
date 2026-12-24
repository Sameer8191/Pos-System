import "server-only";
import { normalizeIndianMobile } from "./phone";

type ReceiptSms = {
  to: string;
  customerName: string;
  storeName: string;
  saleId: string;
  totalPaise: number;
  paidPaise: number;
};

const rupees = (paise: number) => (paise / 100).toFixed(2);

/** Sends an approved MSG91 Flow template; flow variables must use these names. */
export const sendReceiptSms = async (message: ReceiptSms): Promise<{ messageId: string }> => {
  const authKey = process.env.MSG91_AUTH_KEY?.trim();
  const templateId = process.env.MSG91_RECEIPT_TEMPLATE_ID?.trim();
  if (!authKey || !templateId) throw new Error("MSG91 receipt SMS is not configured");

  const response = await fetch("https://control.msg91.com/api/v5/flow", {
    method: "POST",
    headers: { accept: "application/json", authkey: authKey, "content-type": "application/json" },
    signal: AbortSignal.timeout(15_000),
    body: JSON.stringify({
      template_id: templateId,
      short_url: "0",
      realTimeResponse: "1",
      recipients: [{
        mobiles: normalizeIndianMobile(message.to),
        customer_name: message.customerName,
        store_name: message.storeName,
        sale_id: message.saleId,
        total_amount: rupees(message.totalPaise),
        amount_paid: rupees(message.paidPaise),
      }],
    }),
  });
  const result = await response.json().catch(() => ({})) as { type?: string; message?: string; request_id?: string; requestId?: string };
  if (!response.ok || result.type?.toLowerCase() === "error") throw new Error("MSG91 rejected the receipt SMS");
  const messageId = result.request_id ?? result.requestId ?? result.message;
  if (!messageId) throw new Error("MSG91 did not return a message ID");
  return { messageId };
};
