import { afterEach, describe, expect, it, vi } from "vitest";
import { sendReceiptSms } from "../../../../server/integrations/notifications/sms.service";
import { sendReceiptWhatsApp } from "../../../../server/integrations/notifications/whatsapp.service";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("receipt provider integrations", () => {
  it("sends MSG91 Flow requests with normalized mobile and approved template variables", async () => {
    vi.stubEnv("MSG91_AUTH_KEY", "test-auth-key");
    vi.stubEnv("MSG91_RECEIPT_TEMPLATE_ID", "approved-flow-id");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ type: "success", message: "msg-123" }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const sent = await sendReceiptSms({ to: "+91 98765 43210", customerName: "Asha", storeName: "Main Store", saleId: "sale-1", totalPaise: 12345, paidPaise: 12000 });
    const request = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(sent.messageId).toBe("msg-123");
    expect(request.recipients[0]).toMatchObject({ mobiles: "919876543210", sale_id: "sale-1", total_amount: "123.45" });
  });

  it("sends Meta WhatsApp approved-template messages and returns the provider ID", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "phone-id");
    vi.stubEnv("WHATSAPP_RECEIPT_TEMPLATE_NAME", "pos_receipt");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ messages: [{ id: "wamid-123" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const sent = await sendReceiptWhatsApp({ to: "9876543210", storeName: "Main Store", saleId: "sale-1", totalPaise: 12345, paidPaise: 12000 });
    const request = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(sent.messageId).toBe("wamid-123");
    expect(request.type).toBe("template");
    expect(request.to).toBe("919876543210");
    expect(request.template.components[0].parameters[2].text).toBe("123.45");
  });
});
