---
type: object
cluster: media
universe: live
status: verified
verified_at: 2026-12-25
commit: 59e062c
entity: server/src/prisma/schema.prisma
---

# Media

Canonical catalog item (book, movie, TV show/season, anime, manga, video game, board game, music album/track, or user-created custom item), stored in Prisma `Media`.

## Why this shape

An item is whatever the provider counts as one item — never split or join into "versions". Provider-specific facts live in a single strictly-validated JSONB `details` column instead of sparse nullable columns, while bookkeeping timestamps (`syncedAt`, `syncCheckedAt`, `purgedAt`) stay typed columns so refresh/sync queries stay indexed.

## Shape

- `Media` table with `provider` (`IdSource?`), `providerId`, `subtype` (`MediaSubtype?`: `album`, `track`, `show`, `season`), `parentId` (self-relation for album→track and show→season), `details` (JSONB), `syncedAt`, `syncCheckedAt`, `purgedAt` — `server/src/prisma/schema.prisma:76`
- `MediaAltTitle` table (`TitleKind`: `original` | `alternate`), deduped on `(mediaId, titleKey)` and capped at 25 per media via `server/src/services/altTitleService.ts`; `originalTitle` is derived from `altTitles` in `server/src/repositories/mediaFormat.ts` rather than stored as a column on `Media`
- Strict per-subtype `details` Zod validation rejecting unknown keys (`validateDetails`) — `server/src/schemas/detailsSchemas.ts:147`
- Canonical write helper (`applySearchResultToMedia`) — `server/src/services/applySearchResult.ts:40`
- Goodreads→Open Library edition dedupe (`mergeMediaInto`) — `server/src/services/mediaMergeService.ts:128`
- Steam cover fallback (`library_600x900.jpg` → `header.jpg`) — `client/src/lib/mediaView.ts`

## Connected to

- **owns:** [media-external-id.md](media-external-id.md), `MediaAltTitle` (original and alternate titles, deduped on `(mediaId, titleKey)`), child `Media` rows (tracks/seasons via `parentId`)
- **owned-by:** [media-type-and-taxonomy.md](media-type-and-taxonomy.md) (`mediaTypeId`); custom items owned by [../auth/user.md](../auth/user.md)
- **joins:** [../journaling/user-log.md](../journaling/user-log.md), [media-type-and-taxonomy.md](media-type-and-taxonomy.md) (`MediaGenre`, `MediaCreator`)
- **looks-like-but-is-not:** [../journaling/user-log.md](../journaling/user-log.md) — `Media` is shared catalog metadata; per-user status/rating/notes live on `UserLogs`

## If you change this

- **Hits:** `server/src/schemas/detailsSchemas.ts`, `server/src/repositories/mediaFormat.ts`, `server/src/services/applySearchResult.ts`, `server/src/services/mediaRefreshService.ts`, `server/src/tests/fixtures/demo/demo-media.json`, `client/src/types/mainTypes.ts`
- **Does not hit:** `LogEntry` progress/date fields, `RefreshToken`, `SealedLetter`

## Surfaces

| Surface | Role |
|---|---|
| `server/src/services/mediaService.ts` | reads / writes |
| `server/src/services/mediaRefreshService.ts` | reads / writes (provider updates) |
| `client/src/features/media/` & `client/src/features/logs/` | reads / edits custom media |

## See

- Source: [../../../server/src/prisma/schema.prisma](../../../server/src/prisma/schema.prisma)
- Schema rules: [../../../server/src/schemas/detailsSchemas.ts](../../../server/src/schemas/detailsSchemas.ts)
