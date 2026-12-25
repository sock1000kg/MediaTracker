---
type: process
status: verified
verified_at: 2026-12-25
commit: 59e062c
consumes:
  - ../objects/media/media.md
  - ../objects/media/media-external-id.md
  - ../objects/platform/provider-registry.md
  - ../objects/platform/job-queue.md
  - ../objects/auth/user-api-key.md
produces:
  - ../objects/media/media.md
  - ../objects/media/media-external-id.md
---

# provider-refresh

Re-fetch authoritative metadata and covers from external providers for a single item (`POST /media/:id/refresh`) or an entire library/media type (`POST /media/refresh` via `media.bulkRefresh` job).

## Input → Movement → Output

Single refresh calls `mediaRefreshService.refreshMedia` directly (enforcing a 10-minute `syncedAt` cooldown); bulk refresh enqueues `media.bulkRefresh` (`409` if already running, `202 { jobId }`) and iterates stalest-first over the user's provider-backed logged items. Each item dispatches to its provider refresher (TMDB, RAWG, Steam→RAWG, AniList, Open Library, Goodreads→Open Library merge, MusicBrainz, BGG), routing through `PROVIDER_REGISTRY` rate limiters. Updated metadata, genres, covers, and `syncedAt` are written via `applySearchResultToMedia` (or merged via `promoteGoodreadsToOpenLibrary`).

## Why this shape

Reusing `MediaRefreshService.refreshMedia` inside `bulkRefreshMedia` guarantees one source of truth for provider enrichment rules (e.g. Steam games getting RAWG covers, genres, and `avgPlaytimeHours`) and automatic rate-limit compliance.

## Steps

1. **Single:** `POST /media/:id/refresh` calls `mediaRefreshService.refreshMedia(userId, id)` (10-minute cooldown enforced) — `server/src/api/routes/mediaRoutes.ts`, `server/src/services/mediaRefreshService.ts`.
2. **Bulk:** Settings → Data → Library Refresh (`BulkRefreshCard`) posts `{ mediaType?, force }` to `POST /media/refresh` — `client/src/features/settings/BulkRefreshCard.tsx`, `server/src/api/controllers/mediaController.ts`.
3. `bulkRefreshHandler` calls `mediaRefreshService.bulkRefreshMedia` ordered by `syncedAt asc nulls first` — `server/src/queue/handlers/bulkRefresh.ts`.
4. Bulk loop preloads `getAllApiKeys(userId)`, skips unsupported/unkeyed (Steam requires `rawg`)/cooldown items (unless `force: true`), isolates per-item failures (capped at 20), and reports monotonic progress in `finally`.
5. `useBackgroundJob` polls `GET /jobs/:id` and invalidates `logs`, `medias`, `collections`, and `tags` on completion.

## If you change this

- **Hits:** `server/src/services/mediaRefreshService.ts`, `server/src/services/applySearchResult.ts`, `server/src/queue/handlers/bulkRefresh.ts`, `server/src/api/controllers/mediaController.ts`, `client/src/features/settings/BulkRefreshCard.tsx`
- **Does not hit:** custom media (`provider === null`), `UserLogs` ratings/reviews/tags

## Surfaces

| Surface | Role |
|---|---|
| `client/src/features/settings/BulkRefreshCard.tsx` | Data tab → Library Refresh section |
| `server/src/api/routes/mediaRoutes.ts` | `POST /media/refresh` & `POST /media/:id/refresh` |

## See

- Objects: [../objects/media/media.md](../objects/media/media.md), [../objects/platform/job-queue.md](../objects/platform/job-queue.md)
- Source: [../../server/src/services/mediaRefreshService.ts](../../server/src/services/mediaRefreshService.ts)
