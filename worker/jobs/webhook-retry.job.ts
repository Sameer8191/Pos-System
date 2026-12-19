import "server-only";

import type { Job } from "bullmq";
import { z } from "zod";

// Job payload validation
export const webhookRetryJobSchema = z.object({
  tenantId: z.string().min(1),
  deliveryId: z.string().min(1),
});

// Job data type
export type WebhookRetryJobData = z.infer<typeof webhookRetryJobSchema>;

// Possible retry outcomes
export type WebhookRetryJobResult = {
  deliveryId: string;
  status: "DELIVERED" | "ALREADY_DELIVERED" | "NOT_RETRYABLE";
};

// Webhook retry handler dependency
export type WebhookRetryHandler = (
  data: WebhookRetryJobData,
) => Promise<WebhookRetryJobResult>;

// Job processor
export const createWebhookRetryProcessor = (
  retryWebhook: WebhookRetryHandler,
) => {
  return async (
    job: Job<WebhookRetryJobData>,
  ): Promise<WebhookRetryJobResult> => {
    // Validate incoming job data
    const validatedData = webhookRetryJobSchema.parse(job.data);

    // Update job progress
    await job.updateProgress(10);

    // Retry webhook delivery
    const result = await retryWebhook(validatedData);

    // Update job progress
    await job.updateProgress(100);

    return result;
  };
};
