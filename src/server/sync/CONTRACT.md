# Offline sync API contract

The authenticated client syncs one authorized store at a time.

## Push

`POST /api/sync/push`

```json
{
  "storeId": "<store id>",
  "operations": [
    {
      "id": "<stable client operation id>",
      "tenantId": "<tenant id>",
      "storeId": "<store id>",
      "operation": "CREATE",
      "entityType": "SALE",
      "entityId": "<local entity id>",
      "payload": {},
      "createdAt": 0
    }
  ]
}
```

Operation IDs must stay stable across retries, contain 8–64 letters, numbers, `_` or `-`, and be unique within a batch. The store in the body must match every operation and the authenticated tenant. Batches contain 1–100 operations and are limited to 1 MiB. Supported entity types are `SALE`, `INVENTORY`, and `PAYMENT`; all currently use `CREATE` as the operation kind.

The endpoint returns HTTP 200 for a processed batch, including partial failure results:

```json
{
  "success": false,
  "data": {
    "acknowledgedIds": ["operation id"],
    "results": [
      { "operationId": "operation id", "status": "SYNCED" },
      { "operationId": "another id", "status": "CONFLICT", "code": "INVALID_OPERATION", "message": "reason" }
    ],
    "saleMappings": [
      { "operationId": "operation id", "localSaleId": "local id", "saleId": "server id", "invoiceNumber": null }
    ]
  }
}
```

Only IDs in `acknowledgedIds` can be removed from the client outbox. Each result is `SYNCED`, `RETRYABLE`, or `CONFLICT`. Retryable failures stay in the outbox and may be sent again automatically. Conflicts stay in the outbox with their code and message, but are not retried automatically; a user must correct the cause and explicitly retry or discard the operation. Sale, payment, and inventory services provide idempotent replay protection using the operation ID as their domain client ID/reference. Sale operations run before payments in a batch so a payment can refer to the local sale ID; the response maps that sale to its canonical server ID.

Permissions are checked per type: sales and payments require `sales:create`; discounted sales also require `sales:discount`; inventory requires `inventory:manage`. Inventory's operation timestamp is used as its `occurredAt` when the payload does not provide one. Offline sale payloads include a server-signed price/tax snapshot and a sale timestamp; the server verifies the proof, recomputes totals, uses the captured timestamp, and allows stock to go negative when the offline sale is later than current inventory. Sale timestamps more than five minutes in the future are rejected. Normal online sales still require an open shift and current stock. Successful sales create durable webhook deliveries and schedule receipt and low-stock queue work after the response. Inventory webhook and low-stock queue work also runs after the response.

## Pull

`GET /api/sync/pull?storeId=<store id>&cursor=<opaque cursor>`

Pull requires `sales:read`. It returns up to 100 visible changes, an opaque `nextCursor`, and `hasMore`. Continue requesting pages while `hasMore` is true, applying each page before persisting its cursor. Inventory events are omitted for users without `inventory:manage`, but the cursor advances past them so the client does not get stuck.

Current emitted change types are:

| Entity | Operations | Payload source |
| --- | --- | --- |
| `SALE` | `UPSERT`, `UPDATE` | Canonical sale snapshot or status change |
| `INVENTORY` | `APPEND` | Stock ledger entry |
| `PAYMENT` | `APPEND` | Payment record |

Clients must treat append records as immutable and make `UPSERT`/`UPDATE` application repeatable. The server cursor orders by `(createdAt, id)` to keep pagination stable when multiple changes share a timestamp.

### Conflict policy

The server is authoritative for synchronized records. Invalid payloads, scope mismatches, duplicate IDs in one batch, and permanent domain rejections produce `CONFLICT` with a stable code and actionable message. Temporary failures produce `RETRYABLE`; retry the same operation ID so domain idempotency can resolve an uncertain commit safely. Replaying an acknowledged operation with the same operation ID returns the domain service's existing result rather than creating a second sale, payment, or inventory movement. Clients apply pulled sale `UPSERT` and `UPDATE` snapshots idempotently, with the latest ordered server change replacing the local server-backed state. This feed does not support concurrent client edits to existing sales, inventory ledger entries, or payments, so there is no client-wins merge or field-level merge.

Current conflict codes include `DUPLICATE_OPERATION_ID`, `SCOPE_MISMATCH`, `INVALID_OPERATION`, and `DOMAIN_<status code>`. A conflict is an operation-level rejection, not a persisted server-side merge record. The client retains its payload and displays the conflict until the user retries or discards it.

## Important boundaries

Product catalog snapshots are loaded through the authorized product API, not the change feed. Customer and settings records are not currently emitted to the sync feed. The push endpoint does not accept catalog/customer edits or destructive operations; adding those requires explicit schemas, authorization, idempotency, and change-feed writes before clients should send them.
