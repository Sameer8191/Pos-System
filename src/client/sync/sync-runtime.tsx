"use client";

import { useCallback, useEffect, useState } from "react";
import { createHttpSyncTransport } from "./http-transport";
import { runSyncEngine, type SyncEngineResult } from "./sync-engine";
import { subscribeToNetworkStatus } from "./network-status";
import { applyServerChanges, reconcileSyncedSale, refreshLocalProductCatalog, type ServerSyncChange } from "./apply-changes";
import { initializeSyncMeta, markSyncCompleted } from "../repositories/sync-meta.local.repo";
import { archiveDiscardedOutboxOperation, getConflictedOutboxOperations, getDiscardedOutboxOperations, retryAllFailedOutboxOperations, retryConflictedOutboxOperation } from "./outbox";

type Store = { id: string; name: string; code: string };
type AuthMe = {
  success: boolean;
  data?: { tenantId: string; pinnedStoreId: string | null; stores: Store[] };
};

const SELECTED_STORE_KEY = "pos:selected-store";
const SYNC_INTERVAL_MS = 30_000;

export function SyncRuntime() {
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [stores, setStores] = useState<Store[]>([]);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [status, setStatus] = useState("Checking session");
  const [lastResult, setLastResult] = useState<SyncEngineResult | null>(null);
  const [conflicts, setConflicts] = useState<Awaited<ReturnType<typeof getConflictedOutboxOperations>>>([]);
  const [discarded, setDiscarded] = useState<Awaited<ReturnType<typeof getDiscardedOutboxOperations>>>([]);

  useEffect(() => {
    let active = true;
    const loadSession = async () => {
      try {
        const response = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
        if (response.status === 401) {
          if (active) {
            setTenantId(null);
            setStores([]);
            setStoreId(null);
          }
          return;
        }
        if (!response.ok) throw new Error("Could not load the signed-in session");
        const result = await response.json() as AuthMe;
        if (!active || !result.success || !result.data) return;
        const { tenantId: currentTenantId, stores: availableStores, pinnedStoreId } = result.data;
        const remembered = window.localStorage.getItem(SELECTED_STORE_KEY);
        const selected = availableStores.find((store) => store.id === pinnedStoreId) ??
          availableStores.find((store) => store.id === remembered) ??
          (availableStores.length === 1 ? availableStores[0] : null);
        setTenantId(currentTenantId);
        setStores(availableStores);
        setStoreId(selected?.id ?? null);
        setStatus(availableStores.length ? "Select a store to sync" : "No stores available");
      } catch {
        if (active) setStatus("Sync session unavailable");
      }
    };
    void loadSession();
    const interval = window.setInterval(() => void loadSession(), 60_000);
    const handleFocus = () => void loadSession();
    window.addEventListener("focus", handleFocus);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
    };
  }, []);

  const runSync = useCallback(async () => {
    if (!tenantId || !storeId) return;
    if (!navigator.onLine) {
      setStatus("Offline; changes are saved on this device");
      return;
    }
    setStatus("Syncing");
    try {
      await retryAllFailedOutboxOperations(tenantId);
      const meta = await initializeSyncMeta(tenantId, storeId);
      const transport = createHttpSyncTransport<ServerSyncChange>(storeId);
      const result = await runSyncEngine({
        tenantId,
        storeId,
        cursor: meta.lastSyncCursor,
        transport,
        applyChanges: (changes) => applyServerChanges(changes, tenantId, storeId),
        saveCursor: (cursor) => markSyncCompleted(tenantId, storeId, cursor),
        onOperationSynced: async (operation, response) => {
          const mapping = response.saleMappings?.find((item) => item.operationId === operation.id);
          if (operation.entityType === "SALE" && mapping) {
            await reconcileSyncedSale(operation.entityId, mapping.saleId, mapping.invoiceNumber, tenantId, storeId);
          }
        },
      });
      setLastResult(result);
      setConflicts(await getConflictedOutboxOperations(tenantId, storeId));
      setDiscarded(await getDiscardedOutboxOperations(tenantId, storeId));
      setStatus(result.failed ? `Synced with ${result.failed} failed item(s)` : "Synced");
    } catch {
      setStatus("Sync will retry when online");
    }
  }, [tenantId, storeId]);

  useEffect(() => {
    if (!tenantId || !storeId) return;
    void refreshLocalProductCatalog(tenantId, storeId).catch(() => undefined).finally(() => runSync());
    const interval = window.setInterval(() => void runSync(), SYNC_INTERVAL_MS);
    const unsubscribe = subscribeToNetworkStatus((network) => {
      if (network === "ONLINE") void runSync();
      else setStatus("Offline; changes are saved on this device");
    });
    const handleFocus = () => { if (navigator.onLine) void runSync(); };
    window.addEventListener("focus", handleFocus);
    return () => {
      window.clearInterval(interval);
      unsubscribe();
      window.removeEventListener("focus", handleFocus);
    };
  }, [tenantId, storeId, runSync]);

  if (!tenantId) return null;

  return (
    <aside aria-label="Offline sync status" className="fixed bottom-3 right-3 z-50 flex items-center gap-2 rounded-lg border border-white/15 bg-slate-950/90 px-3 py-2 text-xs text-white shadow-lg">
      {stores.length > 1 ? (
        <label className="flex items-center gap-2">
          Store
          <select
            aria-label="Store for offline sync"
            className="rounded bg-slate-800 px-2 py-1"
            value={storeId ?? ""}
            onChange={(event) => {
              const nextStoreId = event.target.value || null;
              if (nextStoreId) window.localStorage.setItem(SELECTED_STORE_KEY, nextStoreId);
              setStoreId(nextStoreId);
            }}
          >
            <option value="">Choose store</option>
            {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
          </select>
        </label>
      ) : storeId ? (
        <>
          <span>{stores.find((store) => store.id === storeId)?.name}</span>
          <span aria-live="polite">{status}</span>
          {lastResult && <span>↑ {lastResult.pushed} · ↓ {lastResult.pulled}</span>}
          <button type="button" className="rounded border border-white/20 px-2 py-1" onClick={() => void runSync()}>Sync now</button>
        </>
      ) : <span aria-live="polite">{status}</span>}
      {storeId && stores.length > 1 && <><span aria-live="polite">{status}</span><button type="button" className="rounded border border-white/20 px-2 py-1" onClick={() => void runSync()}>Sync now</button></>}
      {conflicts.length > 0 && <section aria-label="Sync conflicts" className="max-w-xs border-l border-amber-400 pl-2 text-amber-200">
        <p>{conflicts.length} operation(s) need attention</p>
        <p>{conflicts[0].conflictCode}: {conflicts[0].conflictMessage}</p>
        <button type="button" className="underline" onClick={async () => {
          await retryConflictedOutboxOperation(conflicts[0].id);
          setConflicts((current) => current.filter((item) => item.id !== conflicts[0].id));
          void runSync();
        }}>Retry this operation</button>
        <button type="button" className="ml-2 underline" onClick={async () => {
          const operation = conflicts[0];
          if (!window.confirm("Discard this unsynced operation? A manager must approve, and the operation will remain in the discarded archive on this device.")) return;
          try {
            const response = await fetch("/api/sync/discard", {
              method: "POST",
              credentials: "same-origin",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ storeId: operation.storeId, operationId: operation.id }),
            });
            if (!response.ok) throw new Error("Manager permission is required to discard a sync conflict");
            await archiveDiscardedOutboxOperation(operation.id, operation.tenantId, operation.storeId);
            setConflicts((current) => current.filter((item) => item.id !== operation.id));
            setDiscarded(await getDiscardedOutboxOperations(operation.tenantId, operation.storeId));
          } catch (error) {
            setStatus(error instanceof Error ? error.message : "Could not archive the conflict");
          }
        }}>Discard (manager)</button>
      </section>}
      {discarded.length > 0 && <details className="text-slate-300">
        <summary>{discarded.length} discarded operation(s) archived</summary>
        <ul>{discarded.map((operation) => <li key={operation.id}>
          {operation.entityType} {operation.entityId} · {new Date(operation.discardedAt).toLocaleString()}
        </li>)}</ul>
      </details>}
    </aside>
  );
}
