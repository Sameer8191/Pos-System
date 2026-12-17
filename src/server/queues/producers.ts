import "server-only";

import type { JobsOptions } from "bullmq";

import {
  notificationQueue,
  reportQueue,
  syncQueue,
  maintenanceQueue,
} from "./index";

// Notification producer
export const addNotificationJob = async <T>(
  name: string,
  data: T,
  options?: JobsOptions,
) => {
  return notificationQueue.add(name, data, options);
};

// Report producer
export const addReportJob = async <T>(
  name: string,
  data: T,
  options?: JobsOptions,
) => {
  return reportQueue.add(name, data, options);
};

// Sync producer
export const addSyncJob = async <T>(
  name: string,
  data: T,
  options?: JobsOptions,
) => {
  return syncQueue.add(name, data, options);
};

// Maintenance producer
export const addMaintenanceJob = async <T>(
  name: string,
  data: T,
  options?: JobsOptions,
) => {
  return maintenanceQueue.add(name, data, options);
};
