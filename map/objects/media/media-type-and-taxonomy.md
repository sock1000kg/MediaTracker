---
type: object
cluster: media
universe: live
status: verified
verified_at: 2026-12-25
commit: 59e062c
entity: server/src/prisma/schema.prisma
---

# MediaType and Taxonomy

Normalized media classification tables: `MediaType` (per-user or system types: book, movie, tv, anime, manga, game, boardgame, music), `Genre` / `MediaGenre` (displayed as "Categories" in UI), and `Creator` / `MediaCreator`.

## Why this shape

Separating `Genre` and `Creator` into normalized join tables lets filtering, stats aggregation, and provider refreshes replace/reconcile categories cleanly without duplicating strings across `Media` rows.

## Shape

- `Genre` / `MediaGenre`, `Creator` / `MediaCreator`, `MediaType` models — `server/src/prisma/schema.prisma:119`, `server/src/prisma/schema.prisma:137`, `server/src/prisma/schema.prisma:168`
- Genre normalization & write service — `server/src/services/genreService.ts`
- MediaType CRUD — `server/src/services/mediaTypeService.ts`
- Bulk-refresh allowed provider media types (`BULK_REFRESH_MEDIA_TYPES`) — `server/src/schemas/mediaSchemas.ts`

## Connected to

- **owns:** none
- **owned-by:** [../auth/user.md](../auth/user.md) (custom `MediaType` rows)
- **joins:** [media.md](media.md)
- **looks-like-but-is-not:** [../journaling/tag.md](../journaling/tag.md) — `Genre` is shared provider metadata on `Media`; `Tag` is user-defined labels on `UserLogs`

## If you change this

- **Hits:** `server/src/services/genreService.ts`, `server/src/services/applySearchResult.ts`, `server/src/schemas/mediaSchemas.ts`, `client/src/lib/resultView.ts`, `client/src/lib/statsPile.ts`
- **Does not hit:** `Tag` / `LogTag`, `Collection`

## Surfaces

| Surface | Role |
|---|---|
| `server/src/services/genreService.ts` | reads / writes |
| `server/src/services/mediaTypeService.ts` | reads / writes |
| `client/src/features/logs/`, `client/src/features/stats/` | reads (filters, chips, stats) |

## See

- Source: [../../../server/src/prisma/schema.prisma](../../../server/src/prisma/schema.prisma)
- Genre service: [../../../server/src/services/genreService.ts](../../../server/src/services/genreService.ts)
