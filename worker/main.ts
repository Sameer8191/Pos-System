import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { closeWorkers, startWorkers, type WorkerHandlers } from "./index";
import { db } from "@/src/server/prisma/db";
import { addReportJob } from "@/src/server/queues/producers";
import { WORKER_JOB_NAMES } from "@/src/server/queues";
import { enqueuePendingWebhookDeliveries } from "@/src/server/services/webhooks/webhook.service";

const handlersPath = process.env.WORKER_HANDLERS_MODULE?.trim();

const localDate = (date: Date, timeZone: string) => {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
};

const enqueueDailyReports = async () => {
  const stores = await db.orm.public.Store.where({ isActive: true, deletedAt: null }).all();
  const now = new Date();
  await Promise.all(stores.flatMap((store) => {
    const date = localDate(now, store.timezone);
    const summaryDate = localDate(new Date(now.getTime() - 24 * 60 * 60 * 1000), store.timezone);
    const common = { tenantId: store.tenantId, storeId: store.id };
    return [
      addReportJob(
        WORKER_JOB_NAMES.STOCK_SNAPSHOT,
        { ...common, snapshotDate: date },
        { jobId: `snapshot-${store.id}-${date}` },
      ),
      addReportJob(
        WORKER_JOB_NAMES.DAILY_SUMMARY,
        { ...common, summaryDate },
        { jobId: `summary-${store.id}-${summaryDate}` },
      ),
    ];
  }));
};

const main = async () => {
  const handlersModule = handlersPath
    ? await import(pathToFileURL(resolve(handlersPath)).href)
    : await import("./handlers");
  const handlers = handlersModule.handlers as WorkerHandlers | undefined;
  if (!handlers) throw new Error(`${handlersPath ?? "worker/handlers.ts"} must export a 'handlers' object`);

  startWorkers(handlers);
  console.info("Background workers started");
  let schedulerBusy = false;
  const runScheduler = async () => {
    if (schedulerBusy) return;
    schedulerBusy = true;
    try {
      await enqueueDailyReports();
      await enqueuePendingWebhookDeliveries();
    } catch (error) {
      console.error("Daily report scheduling failed", error);
    } finally {
      schedulerBusy = false;
    }
  };
  await runScheduler();
  const scheduler = setInterval(() => void runScheduler(), 60_000);

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.info(`Stopping workers after ${signal}`);
    clearInterval(scheduler);
    await closeWorkers();
    process.exit(0);
  };
  process.once("SIGINT", () => void shutdown("SIGINT"));
  process.once("SIGTERM", () => void shutdown("SIGTERM"));
};

void main().catch((error: unknown) => {
  console.error("Worker startup failed", error);
  process.exitCode = 1;
});
