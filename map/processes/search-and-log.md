---
type: process
status: verified
verified_at: 2026-12-25
commit: 59e062c
consumes:
  - ../objects/platform/provider-registry.md
  - ../objects/auth/user-api-key.md
produces:
  - ../objects/media/media.md
  - ../objects/media/media-external-id.md
  - ../objects/journaling/user-log.md
---

# search-and-log

Search an external media provider with URL-synced query state and abortable requests, then upsert the chosen `Media` + `UserLogs` in one call.

## Input → Movement → Output

A user query in a search page flows through `useProviderSearch` (with `AbortSignal` forwarding) to `/search/*`, which calls the provider via `providerFetch` + `PROVIDER_REGISTRY`. Picking a result opens `LogJournalDialog` via `useSearchLogging`, which sends `PUT /media/media-log`. The server upserts the canonical `Media` (validated by `detailsSchemas.ts`), records `MediaExternalId`, and creates/updates the user's `UserLogs` + optional initial `LogEntry`.

## Why this shape

Combining media upsert and log creation in `PUT /media/media-log` guarantees a logged search result always has a valid canonical `Media` row without orphan catalog records or duplicate provider rows.

## Steps

1. Search page syncs query to URL (`useUrlSearchQuery`) and fetches via `useProviderSearch` forwarding `AbortSignal` — `client/src/hooks/useUrlSearchQuery.ts`, `client/src/hooks/useProviderSearch.ts`, `client/src/api/search.ts`.
2. `searchControllers` validates query params and calls `server/src/services/search/*` — `server/src/api/routes/searchRoutes.ts`.
3. Outbound HTTP uses `providerFetch` (rate limiter, timeout, retry, BYOK key) — `server/src/providers/providerFetch.ts:49`.
4. User logs a result through `useSearchLogging` → `PUT /media/media-log` — `client/src/hooks/useSearchLogging.tsx`, `server/src/api/controllers/mediaController.ts`.
5. `mediaService.createMediaAndLog` upserts `Media` + `MediaExternalId` + `UserLogs` — `server/src/services/mediaService.ts`.

## If you change this

- **Hits:** `server/src/providers/registry.ts`, `server/src/services/search/*`, `server/src/api/controllers/searchControllers.ts`, `client/src/hooks/useProviderSearch.ts`, `client/src/features/search/*`
- **Does not hit:** `JobQueue`, `SealedLetter`

## Surfaces

| Surface | Role |
|---|---|
| `client/src/features/search/` | 6 provider search sections |
| `server/src/api/routes/searchRoutes.ts` & `mediaRoutes.ts` | search & `PUT /media/media-log` |

## See

- Objects: [../objects/platform/provider-registry.md](../objects/platform/provider-registry.md), [../objects/media/media.md](../objects/media/media.md)
- Source: [../../server/src/api/controllers/searchControllers.ts](../../server/src/api/controllers/searchControllers.ts)
