import { describe, expect, it } from "vitest";
import { createCustomerSchema } from "../../../../server/validators/sales/customer.schema";

describe("customer schema", () => {
  const validCustomer = {
    name: "  Sam Customer ",
    email: "SAM@example.com",
    phone: "9876543210",
  };

  it("trims text and normalizes email", () => {
    expect(createCustomerSchema.parse(validCustomer)).toEqual({
      name: "Sam Customer",
      email: "sam@example.com",
      phone: "9876543210",
      creditLimit: 0,
      whatsappReceiptOptIn: false,
    });
  });

  it("rejects invalid Indian mobile numbers and overlong addresses", () => {
    expect(
      createCustomerSchema.safeParse({ ...validCustomer, phone: "5123456789" })
        .success,
    ).toBe(false);
    expect(
      createCustomerSchema.safeParse({
        ...validCustomer,
        address: "x".repeat(251),
      }).success,
    ).toBe(false);
  });
});
