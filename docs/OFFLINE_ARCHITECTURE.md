# Dokkit Offline Architecture

**Principle:** Local is source of truth while working. Cloud is sync + multi-device.

## Modules (`lib/offline/`)

| Module | Role |
|--------|------|
| `queue` | Durable sync ops with `clientOpId` idempotency |
| `entityCache` | Last-known tasks/jobs/meetings for offline read |
| `syncWorker` | Flush queue when online; per-entity handlers |
| `recovery` | One result contract: `saved`, `queued` or `failed`, plus retryability |
| `taskBridge` | Task cache + local mutate + Supabase flush handler |
| `entityBridges` | Job and meeting create/replay handlers |
| `entityQueue` | Queued jobs for a surface to show as "not yet synced" |
| `captureDraft` | Device draft for capture text, with a read-back check |
| `status` | Pending count + human label |

## The recovery contract

`commitWithRecovery` tries the server once and returns one of three states:

- `saved` — the server accepted the write.
- `queued` — a retryable failure (no connection, timeout, 429, 5xx), kept in the
  durable queue under one `clientOpId`.
- `failed` — the server refused it, or the device refused to keep it. Nothing
  changed, and the surface must say so.

A surface must not show `saved` unless the server accepted the write. Queued
jobs appear under "Not yet synced" and open only after they reach the server.

## Families

| Family | Write path | Replay handler |
|--------|-----------|----------------|
| Task | `localPatchTask` / queue, direct Supabase fallback | `taskBridge` |
| Job | `commitJobCreate` in `entityBridges` | `entityBridges` |
| Meeting | `commitMeetingCreate` (`/api/meetings`), queue row | `entityBridges` |
| Travel | `queueTravelMutation`, managed by the trip page | `travelOffline` |
| Capture draft | `captureDraft` (local text) | none needed |

## App wiring

1. `<OfflineSyncBootstrap />` in the app chrome registers one handler per family
   and resumes the queue on reconnect.
2. `<OfflineStatusBar userId={...} />` shows pending and failed counts and offers
   Retry sync when online.
3. `flushSyncQueue` dispatches `dokkit:sync-flushed`; surfaces refresh their
   queued rows from it.

## Not yet

- Conflict UI beyond last-write-wins
- IndexedDB if localStorage quota becomes an issue
- Field-level merge for two devices editing the same row offline
