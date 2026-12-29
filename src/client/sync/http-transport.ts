"use client";

import type { LocalOutbox } from "../db/local-db";
import type { PullChangesResult, PushBatchResult, SyncTransport } from "./sync-engine";

type PushResponse = {
  success: boolean;
  data?: {
    acknowledgedIds: string[];
    results?: PushBatchResult["results"];
    saleMappings?: { operationId: string; saleId: string; invoiceNumber: string | null }[];
  };
  message?: string;
};

type PullResponse<T> = {
  success: boolean;
  data?: PullChangesResult<T>;
  message?: string;
};

async function readJson<T>(response: Response): Promise<T> {
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || typeof body !== "object" || body === null) {
    throw new Error(`Sync request failed (${response.status})`);
  }
  return body as T;
}

export function createHttpSyncTransport<T = unknown>(storeId: string): SyncTransport<T> {
  return {
    async push(operations: LocalOutbox[]): Promise<PushBatchResult> {
      const response = await fetch("/api/sync/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          storeId,
          operations: operations.map(({ id, tenantId, storeId: operationStoreId, operation, entityType, entityId, payload, createdAt }) => ({
            id,
            tenantId,
            storeId: operationStoreId,
            operation,
            entityType,
            entityId,
            payload,
            createdAt,
          })),
        }),
      });
      const body = await readJson<PushResponse>(response);
      if (!body.data) throw new Error(body.message ?? "Sync push failed");
      return body.data;
    },

    async pull(cursor: string | null): Promise<PullChangesResult<T>> {
      const query = new URLSearchParams({ storeId });
      if (cursor) query.set("cursor", cursor);
      const response = await fetch(`/api/sync/pull?${query.toString()}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      const body = await readJson<PullResponse<T>>(response);
      if (!body.data) throw new Error(body.message ?? "Sync pull failed");
      return body.data;
    },
  };
}
