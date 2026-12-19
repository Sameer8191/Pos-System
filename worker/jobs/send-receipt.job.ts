import "server-only";

import type { Job } from "bullmq";
import { z } from "zod";

// Supported receipt delivery channels
export const RECEIPT_CHANNELS = ["WHATSAPP", "EMAIL", "SMS"] as const;

// Job payload validation
export const sendReceiptJobSchema = z.object({
  tenantId: z.string().min(1),
  storeId: z.string().min(1),
  saleId: z.string().min(1),

  channels: z
    .array(z.enum(RECEIPT_CHANNELS))
    .min(1)
    .max(3)
    .refine(
      (channels) => new Set(channels).size === channels.length,
      "Duplicate receipt channels are not allowed",
    ),
});

// Job data type
export type SendReceiptJobData = z.infer<typeof sendReceiptJobSchema>;

// Job result
export type SendReceiptJobResult = {
  saleId: string;
  attemptedChannels: SendReceiptJobData["channels"];
  status: "COMPLETED";
};

// Delivery dependency
export type SendReceiptHandler = (data: SendReceiptJobData) => Promise<void>;

// Job processor
export const createSendReceiptProcessor = (sendReceipt: SendReceiptHandler) => {
  return async (
    job: Job<SendReceiptJobData>,
  ): Promise<SendReceiptJobResult> => {
    // Validate incoming job data
    const validatedData = sendReceiptJobSchema.parse(job.data);

    // Update job progress
    await job.updateProgress(10);

    // Execute receipt delivery
    await sendReceipt(validatedData);

    await job.updateProgress(100);

    return {
      saleId: validatedData.saleId,
      attemptedChannels: validatedData.channels,
      status: "COMPLETED",
    };
  };
};
