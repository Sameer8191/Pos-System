import "server-only";

import type { Job } from "bullmq";
import { z } from "zod";

// Job payload validation
export const stockSnapshotJobSchema = z.object({
  tenantId: z.string().min(1),
  storeId: z.string().min(1),

  // Snapshot date in YYYY-MM-DD format
  snapshotDate: z.iso.date(),
});

// Job data type
export type StockSnapshotJobData = z.infer<typeof stockSnapshotJobSchema>;

// Job result
export type StockSnapshotJobResult = {
  storeId: string;
  snapshotDate: string;
  productCount: number;
  status: "CREATED" | "ALREADY_EXISTS";
};

// Snapshot handler dependency
export type StockSnapshotHandler = (
  data: StockSnapshotJobData,
) => Promise<StockSnapshotJobResult>;

// Job processor
export const createStockSnapshotProcessor = (
  createStockSnapshot: StockSnapshotHandler,
) => {
  return async (
    job: Job<StockSnapshotJobData>,
  ): Promise<StockSnapshotJobResult> => {
    // Validate incoming job data
    const validatedData = stockSnapshotJobSchema.parse(job.data);

    // Update job progress
    await job.updateProgress(10);

    // Generate and persist inventory snapshot
    const result = await createStockSnapshot(validatedData);

    // Update job progress
    await job.updateProgress(100);

    return result;
  };
};
