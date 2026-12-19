import "server-only";

import type { Job } from "bullmq";
import { z } from "zod";

// Job payload validation
export const lowStockAlertJobSchema = z.object({
  tenantId: z.string().min(1),
  storeId: z.string().min(1),
  productId: z.string().min(1),
});

// Job data type
export type LowStockAlertJobData = z.infer<typeof lowStockAlertJobSchema>;

// Job result
export type LowStockAlertJobResult = {
  productId: string;
  status: "ALERT_SENT" | "NOT_REQUIRED";
};

// Low-stock alert handler dependency
export type LowStockAlertHandler = (
  data: LowStockAlertJobData,
) => Promise<LowStockAlertJobResult>;

// Job processor
export const createLowStockAlertProcessor = (
  handleLowStockAlert: LowStockAlertHandler,
) => {
  return async (
    job: Job<LowStockAlertJobData>,
  ): Promise<LowStockAlertJobResult> => {
    // Validate incoming job data
    const validatedData = lowStockAlertJobSchema.parse(job.data);

    // Update job progress
    await job.updateProgress(10);

    // Check stock and send notification if necessary
    const result = await handleLowStockAlert(validatedData);

    // Update job progress
    await job.updateProgress(100);

    return result;
  };
};
