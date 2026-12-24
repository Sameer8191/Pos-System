import { z } from "zod";

export const webhookEventSchema = z.enum([
  "sale.created",
  "refund.completed",
  "stock.changed",
]);

export const createWebhookEndpointSchema = z.strictObject({
  url: z.string().trim().url().max(2048),
  secret: z.string().min(16).max(512),
  events: z
    .array(webhookEventSchema)
    .min(1)
    .max(3)
    .refine((events) => new Set(events).size === events.length),
});

export const updateWebhookEndpointSchema = z
  .strictObject({
    url: z.string().trim().url().max(2048).optional(),
    secret: z.string().min(16).max(512).optional(),
    events: z
      .array(webhookEventSchema)
      .min(1)
      .max(3)
      .refine((events) => new Set(events).size === events.length)
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0);

export type WebhookEvent = z.infer<typeof webhookEventSchema>;
