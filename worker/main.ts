import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { closeWorkers, startWorkers, type WorkerHandlers } from "./index";

const handlersPath = process.env.WORKER_HANDLERS_MODULE?.trim();

const main = async () => {
  const handlersModule = handlersPath
    ? await import(pathToFileURL(resolve(handlersPath)).href)
    : await import("./handlers");
  const handlers = handlersModule.handlers as WorkerHandlers | undefined;
  if (!handlers) throw new Error(`${handlersPath ?? "worker/handlers.ts"} must export a 'handlers' object`);

  startWorkers(handlers);
  console.info("Background workers started");

  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.info(`Stopping workers after ${signal}`);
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
