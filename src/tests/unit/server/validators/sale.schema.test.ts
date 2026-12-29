import { describe, expect, it } from "vitest";
import { createReturnSchema } from "../../../../server/validators/sales/return.schema";
import { createSaleSchema } from "../../../../server/validators/sales/sale.schema";

describe("sale schema", () => {
  const validSale = {
    clientId: "sale-client-123",
    storeId: "aaaaaaaaaaaaaaaaaaaaaaaa",
    items: [{ productId: "bbbbbbbbbbbbbbbbbbbbbbbb", quantity: 2 }],
    paymentMethod: "UPI",
    amountPaid: 2_500,
  };

  it("accepts a sale and defaults the discount to zero", () => {
    expect(createSaleSchema.parse(validSale)).toMatchObject({ discount: 0, receiptChannels: ["EMAIL"] });
  });

  it("accepts independent email, SMS, and WhatsApp receipt channels", () => {
    expect(createSaleSchema.parse({ ...validSale, receiptChannels: ["SMS", "WHATSAPP"] }).receiptChannels).toEqual(["SMS", "WHATSAPP"]);
    expect(createSaleSchema.safeParse({ ...validSale, receiptChannels: ["EMAIL", "EMAIL"] }).success).toBe(false);
  });

  it("accepts positive quantities up to three decimal places", () => {
    expect(
      createSaleSchema.parse({
        ...validSale,
        items: [{ productId: "bbbbbbbbbbbbbbbbbbbbbbbb", quantity: 1.25 }],
      }).items[0].quantity,
    ).toBe("1.25");
    expect(
      createSaleSchema.safeParse({
        ...validSale,
        items: [{ productId: "bbbbbbbbbbbbbbbbbbbbbbbb", quantity: "0.125" }],
      }).success,
    ).toBe(true);
  });

  it("accepts fractional return quantities and normalizes them to strings", () => {
    const parsed = createReturnSchema.parse({
      saleId: "aaaaaaaaaaaaaaaaaaaaaaaa",
      clientId: "return-123",
      reason: "Damaged item",
      items: [
        {
          saleLineId: "bbbbbbbbbbbbbbbbbbbbbbbb",
          quantity: 0.125,
        },
      ],
    });

    expect(parsed.items[0].quantity).toBe("0.125");
  });

  it("rejects empty lines and quantities outside the supported range", () => {
    expect(
      createSaleSchema.safeParse({ ...validSale, items: [] }).success,
    ).toBe(false);
    expect(
      createSaleSchema.safeParse({
        ...validSale,
        items: [{ productId: "bbbbbbbbbbbbbbbbbbbbbbbb", quantity: 0 }],
      }).success,
    ).toBe(false);
    expect(
      createSaleSchema.safeParse({
        ...validSale,
        items: [{ productId: "bbbbbbbbbbbbbbbbbbbbbbbb", quantity: "1.2345" }],
      }).success,
    ).toBe(false);
    expect(
      createSaleSchema.safeParse({
        ...validSale,
        items: [{ productId: "bbbbbbbbbbbbbbbbbbbbbbbb", quantity: "100000000000" }],
      }).success,
    ).toBe(false);
  });

  it("rejects unsupported payment methods and negative payments", () => {
    expect(
      createSaleSchema.safeParse({ ...validSale, paymentMethod: "CHEQUE" })
        .success,
    ).toBe(false);
    expect(
      createSaleSchema.safeParse({ ...validSale, amountPaid: -1 }).success,
    ).toBe(false);
  });

  it("accepts every payment method defined by the database contract", () => {
    for (const paymentMethod of ["CASH", "CARD", "UPI", "CREDIT", "WALLET", "OTHER"]) {
      expect(
        createSaleSchema.safeParse({
          ...validSale,
          paymentMethod,
          ...(paymentMethod === "CREDIT" ? { amountPaid: 0 } : {}),
        }).success,
      ).toBe(true);
    }
  });

  it("accepts split tenders that add up to the amount paid", () => {
    const parsed = createSaleSchema.parse({
      ...validSale,
      paymentMethod: "OTHER",
      payments: [
        { method: "CASH", amount: 1_000, tendered: 1_000 },
        { method: "UPI", amount: 1_500, reference: "upi-txn-42" },
      ],
    });
    expect(parsed.payments).toHaveLength(2);
  });

  it("rejects split tenders with a wrong total or invalid cash tender", () => {
    const base = {
      ...validSale,
      paymentMethod: "OTHER",
      payments: [
        { method: "CASH", amount: 1_000, tendered: 1_000 },
        { method: "UPI", amount: 1_500 },
      ],
    };
    expect(createSaleSchema.safeParse({ ...base, amountPaid: 2_499 }).success).toBe(false);
    expect(createSaleSchema.safeParse({
      ...base,
      payments: [{ method: "CASH", amount: 1_000, tendered: 999 }, { method: "UPI", amount: 1_500 }],
    }).success).toBe(false);
  });
});
