import { describe, expect, it } from "vitest";
import { createWebhookEndpointSchema, updateWebhookEndpointSchema } from "../../../../server/validators/webhook.schema";

describe("webhook endpoint schemas", () => {
  it("accepts HTTPS endpoints with unique supported events", () => {
    expect(createWebhookEndpointSchema.safeParse({
      url: "https://hooks.example.com/pos",
      secret: "a sufficiently long webhook secret",
      events: ["sale.created", "stock.changed"],
    }).success).toBe(true);
  });

  it("rejects duplicate events, unsupported events, and weak secrets", () => {
    const base = { url: "https://hooks.example.com/pos", secret: "short", events: ["sale.created"] };
    expect(createWebhookEndpointSchema.safeParse(base).success).toBe(false);
    expect(createWebhookEndpointSchema.safeParse({ ...base, secret: "a sufficiently long webhook secret", events: ["sale.created", "sale.created"] }).success).toBe(false);
    expect(createWebhookEndpointSchema.safeParse({ ...base, secret: "a sufficiently long webhook secret", events: ["payment.done"] }).success).toBe(false);
  });

  it("requires at least one update field", () => {
    expect(updateWebhookEndpointSchema.safeParse({}).success).toBe(false);
    expect(updateWebhookEndpointSchema.safeParse({ isActive: false }).success).toBe(true);
  });
});
