import "server-only";

import type { JobsOptions } from "bullmq";
import { notificationQueue, reportQueue } from "./index";
import type {
  NotificationJobName,
  NotificationJobs,
  ReportJobName,
  ReportJobs,
} from "./types";

/** A stable ID is required so BullMQ can ignore duplicate submissions. */
export type EnqueueOptions = Omit<JobsOptions, "jobId"> & {
  jobId: string;
};

const withJobId = (options: EnqueueOptions): JobsOptions => {
  const jobId = options.jobId.trim();
  if (!jobId) throw new Error("Queue jobId cannot be empty");
  if (jobId.includes(":")) {
    throw new Error("Queue jobId cannot contain ':'");
  }
  return { ...options, jobId };
};

export const addNotificationJob = <Name extends NotificationJobName>(
  name: Name,
  data: NotificationJobs[Name],
  options: EnqueueOptions,
) => notificationQueue.add(name, data, withJobId(options));

export const addReportJob = <Name extends ReportJobName>(
  name: Name,
  data: ReportJobs[Name],
  options: EnqueueOptions,
) => reportQueue.add(name, data, withJobId(options));
