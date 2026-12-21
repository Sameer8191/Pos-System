import "server-only";

/**
 * A small polling loop for relaying durable outbox records to a downstream
 * system (for example, a queue or realtime publisher).
 *
 * The caller owns reading records in a stable order and advancing its durable
 * cursor only after `deliver` succeeds. This keeps the relay safe to restart
 * and lets the storage mechanism match the outbox schema in use.
 */
export type OutboxRelayOptions<T> = {
  /** Return the next ordered batch after the caller's current checkpoint. */
  readBatch: (limit: number) => Promise<T[]>;
  /** Deliver one record. Errors leave the record eligible on the next poll. */
  deliver: (record: T) => Promise<void>;
  /** Persist progress after successful delivery. */
  acknowledge: (record: T) => Promise<void>;
  batchSize?: number;
  pollIntervalMs?: number;
  onError?: (error: unknown) => void;
};

const DEFAULT_BATCH_SIZE = 100;
const DEFAULT_POLL_INTERVAL_MS = 1_000;

const wait = (milliseconds: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }

    const timer = setTimeout(done, milliseconds);

    function done(): void {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }

    signal.addEventListener("abort", done, { once: true });
  });


/**
 * Starts a sequential outbox relay and returns a promise that settles when it
 * is stopped. Sequential delivery preserves the order returned by `readBatch`.
 */
export async function runOutboxRelay<T>(
  options: OutboxRelayOptions<T>,
  signal: AbortSignal,
): Promise<void> {
  const batchSize = options.batchSize ?? DEFAULT_BATCH_SIZE;
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;

  if (!Number.isSafeInteger(batchSize) || batchSize < 1) {
    throw new Error("Outbox relay batch size must be a positive integer.");
  }

  if (!Number.isSafeInteger(pollIntervalMs) || pollIntervalMs < 1) {
    throw new Error("Outbox relay poll interval must be a positive integer.");
  }

  while (!signal.aborted) {
    try {
      const records = await options.readBatch(batchSize);

      for (const record of records) {
        if (signal.aborted) return;

        await options.deliver(record);
        await options.acknowledge(record);
      }

      if (records.length === 0) {
        await wait(pollIntervalMs, signal);
      }
    } catch (error) {
      options.onError?.(error);
      await wait(pollIntervalMs, signal);
    }
  }
}
