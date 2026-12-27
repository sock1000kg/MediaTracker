---
type: process
status: verified
verified_at: 2026-12-25
commit: 59e062c
consumes:
  - ../objects/platform/job-queue.md
  - ../objects/platform/provider-registry.md
  - ../objects/auth/user-api-key.md
produces:
  - ../objects/media/media.md
  - ../objects/media/media-external-id.md
  - ../objects/journaling/user-log.md
  - ../objects/journaling/log-entry.md
  - ../objects/journaling/collection.md
---

# provider-import

Ingest an external library export or API snapshot (Goodreads, MyAnimeList, Letterboxd, AniList, Steam) asynchronously via `JobQueue`, deduplicating across providers and streaming progress to Settings → Data.

## Input → Movement → Output

An uploaded file or username/Steam ID hits `POST /imports/*`. `importController` enforces one running job per `(userId, jobName)` (`409 { jobId }`) and enqueues the job (`202 { jobId }`, `clearPayloadOnFinish: true`). The worker parses/enriches items (e.g. Steam→RAWG, AniList `idMal` cross-match), writes via `batchWrite.ts`, and reports progress to `useBackgroundJob` polling `GET /jobs/:id`.

## Why this shape

Imports can take minutes and hit rate-limited external APIs. Offloading to BullMQ keeps HTTP fast, lets users reload/leave the page and resume progress via `GET /jobs?name=...&limit=1`, and deduplicates cross-provider imports (MAL ↔ AniList) via `MediaExternalId`.

## Steps

1. User triggers an import card in Settings → Data (`ImportsForm` → `useBackgroundJob`) — `client/src/features/settings/ImportsForm.tsx`, `client/src/features/settings/useBackgroundJob.ts`.
2. `importController` validates upload/body, checks for an active job (`409` → client attaches via `JobAlreadyRunningError`), and enqueues `import.*` — `server/src/api/controllers/importController.ts`, `client/src/lib/jobs.ts`.
3. Queue handler (`server/src/queue/handlers/*Import.ts`) runs the import service and calls `ctx.updateProgress(pct)` — `server/src/queue/index.ts:44`.
4. `batchWrite.ts` matches existing media (`defaultFindExistingMediaMatch` across `MediaExternalId`) and skips existing logs without clobbering user dates — `server/src/services/imports/batchWrite.ts`.
5. On completion, `useBackgroundJob` invalidates `logs`, `medias`, `collections`, and `tags` queries.

## If you change this

- **Hits:** `server/src/queue/types.ts`, `server/src/api/controllers/importController.ts`, `server/src/api/controllers/jobController.ts`, `server/src/services/imports/*`, `client/src/features/settings/ImportsForm.tsx`, `client/src/features/settings/useBackgroundJob.ts`
- **Does not hit:** `SealedLetter`, `RefreshToken`

## Surfaces

| Surface | Role |
|---|---|
| `server/src/api/routes/importRoutes.ts` & `jobRoutes.ts` | enqueue & poll |
| `client/src/features/settings/ImportsForm.tsx` | Data tab → Imports section |

## See

- Objects: [../objects/platform/job-queue.md](../objects/platform/job-queue.md), [../objects/media/media-external-id.md](../objects/media/media-external-id.md)
- Source: [../../server/src/api/controllers/importController.ts](../../server/src/api/controllers/importController.ts)
