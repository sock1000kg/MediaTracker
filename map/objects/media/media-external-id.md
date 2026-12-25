---
type: object
cluster: media
universe: live
status: verified
verified_at: 2026-12-25
commit: 59e062c
entity: server/src/prisma/schema.prisma
---

# MediaExternalId

Cross-provider identifier table (`MediaExternalId`) linking one `Media` row to IDs from multiple external services or import sources.

## Why this shape

Imports and enrichments frequently cross providers (MAL ↔ AniList via `idMal`, Steam → RAWG, Goodreads ISBN → Open Library work key, Letterboxd → TMDB). Storing external IDs in a dedicated indexed table — never inside `Media.details` — prevents duplicates when re-importing across providers and keeps `Media.provider`/`providerId` reserved for the canonical row.

## Shape

- `MediaExternalId` model (`mediaId`, `provider`, `externalId`, unique constraint on `(provider, externalId)`) — `server/src/prisma/schema.prisma:156`
- Upserted during search/refresh writes (`applySearchResultToMedia`) — `server/src/services/applySearchResult.ts:40`
- Transferred during Goodreads→Open Library merges (`transferImportExternalIds`) — `server/src/services/mediaMergeService.ts:179`

## Connected to

- **owns:** none
- **owned-by:** [media.md](media.md)
- **joins:** none
- **looks-like-but-is-not:** `Media.details` — external IDs must never be stored in `Media.details`

## If you change this

- **Hits:** `server/src/services/imports/batchWrite.ts` (`defaultFindExistingMediaMatch`), `server/src/services/mediaMergeService.ts`, `server/src/services/mediaRefreshService.ts`, `server/src/services/applySearchResult.ts`
- **Does not hit:** `client/src/` UI components (external IDs are primarily server-side lookup keys, exposed read-only for provider links)

## Surfaces

| Surface | Role |
|---|---|
| `server/src/services/imports/` | reads / writes (deduplication) |
| `server/src/services/mediaRefreshService.ts` | reads / writes |
| `client/src/lib/providerLinks.ts` | reads (outgoing links) |

## See

- Source: [../../../server/src/prisma/schema.prisma](../../../server/src/prisma/schema.prisma)
- Merge helper: [../../../server/src/services/mediaMergeService.ts](../../../server/src/services/mediaMergeService.ts)
