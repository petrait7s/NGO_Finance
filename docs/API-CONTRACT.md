# MicroFlow Sync API Contract (v1)

The apps work fully offline. Each device keeps an **outbox** of changes and pushes it to a central server when online. The client is implemented against the `SyncTransport` interface (`packages/core/src/services/sync.ts`); the demo ships `SimulatedSyncServer`, and `HttpSyncTransport` speaks the HTTP contract below. Point a device at a server with **Settings → Updates → Sync server URL** (`sync.server_url`).

## Authentication
`Authorization: Bearer <device token>` – issued by the server when a device is registered (out of scope for the demo).

## Change record
```json
{
  "seq": 1042,                       // device-local monotonic sequence
  "id": "0193a1f2-…",                // outbox entry id (UUID v7) – idempotency key
  "entity": "loan_payments",         // table name
  "entity_id": "0193a1f1-…",         // primary key of the row (UUID v7)
  "op": "insert" | "update",         // soft deletes arrive as update { deleted_at }
  "payload": { "...columns": "..." },// full row for insert, changed columns for update
  "at": "2026-12-01T09:31:02.118Z",
  "device_id": "desk-4f2c9a10b7e1"
}
```
All money values are integer paisa. Every row carries `version`, `updated_at`, `device_id`.

## POST /v1/sync/push
Request `{ "deviceId": "…", "changes": [Change, …] }` (≤ 500 per call, ordered by `seq`).

Response
```json
{ "accepted": ["<change id>", …], "rejected": [{ "id": "…", "reason": "version conflict" }], "serverCursor": "184233" }
```
* The server MUST be idempotent on `change.id`.
* Conflict rule (recommended): last-writer-wins per column using (`updated_at`, `device_id`), except financial tables (`vouchers`, `voucher_lines`, `loan_payments`, `savings_txns`) which are append-only and never conflict (corrections are reversing entries).

## POST /v1/sync/pull
Request `{ "deviceId": "…", "cursor": "184001" | null }` → Response `{ "changes": [Change, …], "cursor": "184233" }`. Changes originating from the requesting device are excluded. The client applies them with the same metadata and stores `cursor`.

## Scoping
The server filters pull results to the device user’s scope (branch / area / all) using the same permission model as the client.

## Errors
HTTP 401 (token), 409 (protocol version mismatch), 413 (batch too large), 5xx (retry with backoff). The client keeps entries pending until accepted.
