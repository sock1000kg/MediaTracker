---
type: object
cluster: platform
universe: live
status: verified
verified_at: 2026-12-25
commit: 59e062c
entity: server/src/queue/types.ts
---

# JobQueue

Typed background worker queue (`JobQueue` interface) backed by BullMQ/Valkey in production (`BullmqQueue`, `lockDuration: 120_000`) and an in-memory fallback (`MemoryQueue`) in tests/local dev without Redis.

## Why this shape

Long-running imports, scheduled syncs, and bulk library refreshes must not block HTTP requests or lose progress across page reloads. A single `JobPayloads` map types every job name and payload; `USER_LISTABLE_JOB_NAMES` controls which jobs clients may query via `GET /jobs`.

## Shape

- Job registry (`JobPayloads`, `USER_IMPORT_JOB_NAMES`, `USER_LISTABLE_JOB_NAMES`) — `server/src/queue/types.ts:3`
- Driver resolution & handler registration (`resolveDriver`, `registerAllHandlers`) — `server/src/queue/index.ts:15`, `server/src/queue/index.ts:44`
- Drivers — `server/src/queue/bullmqQueue.ts`, `server/src/queue/memoryQueue.ts`
- Client polling & 409 attach — `client/src/lib/jobs.ts`, `client/src/features/settings/useBackgroundJob.ts`, `client/src/features/settings/JobStatusFeedback.tsx`

## Connected to

- **owns:** job handlers in `server/src/queue/handlers/` (`goodreadsImport`, `malImport`, `anilistImport`, `steamImport`, `letterboxdImport`, `bulkRefresh`, `tmdbRefresh`, `openLibrarySync`, `completeChildren`, `demoReset`)
- **owned-by:** none
- **joins:** [../auth/user.md](../auth/user.md) (per-user job scoping & 1-running-job-per-user 409 guard)
- **looks-like-but-is-not:** synchronous Express controllers — jobs return `202 { jobId }` immediately and report progress via `GET /jobs/:id`

## If you change this

- **Hits:** `server/src/queue/types.ts`, `server/src/queue/index.ts`, `server/src/api/controllers/jobController.ts`, `server/src/queue/bullmqQueue.ts`, `client/src/features/settings/useBackgroundJob.ts`, external K8s env `REDIS_URL`
- **Does not hit:** synchronous `GET`/`PUT` CRUD endpoints

## Surfaces

| Surface | Role |
|---|---|
| `server/src/api/controllers/importController.ts` & `mediaController.ts` | enqueues jobs (`202` / `409`) |
| `server/src/api/controllers/jobController.ts` | serves `GET /jobs` & `GET /jobs/:id` |
| `client/src/features/settings/useBackgroundJob.ts` | resumes & polls active jobs |

## See

- Source: [../../../server/src/queue/types.ts](../../../server/src/queue/types.ts)
- Wiring: [../../../server/src/queue/index.ts](../../../server/src/queue/index.ts)
