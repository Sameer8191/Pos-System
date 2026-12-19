import "server-only";

import type { Job } from "bullmq";
import { z } from "zod";

// Job payload validation
export const dailySummaryJobSchema = z.object({
  tenantId: z.string().min(1),
  storeId: z.string().min(1),

  // Summary date in YYYY-MM-DD format
  summaryDate: z.iso.date(),
});

// Job data type
export type DailySummaryJobData = z.infer<typeof dailySummaryJobSchema>;

// Job result
export type DailySummaryJobResult = {
  storeId: string;
  summaryDate: string;
  status: "GENERATED" | "ALREADY_EXISTS";
};

// Summary handler dependency
export type DailySummaryHandler = (
  data: DailySummaryJobData,
) => Promise<DailySummaryJobResult>;

// Job processor
export const createDailySummaryProcessor = (
  generateDailySummary: DailySummaryHandler,
) => {
  return async (
    job: Job<DailySummaryJobData>,
  ): Promise<DailySummaryJobResult> => {
    // Validate incoming job data
    const validatedData = dailySummaryJobSchema.parse(job.data);

    // Update job progress
    await job.updateProgress(10);

    // Generate and persist daily summary
    const result = await generateDailySummary(validatedData);

    // Update job progress
    await job.updateProgress(100);

    return result;
  };
};
