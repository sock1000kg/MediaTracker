---
type: object
cluster: journaling
universe: live
status: verified
verified_at: 2026-12-25
commit: 59e062c
entity: server/src/prisma/schema.prisma
---

# Collection

User-curated list of logs (`Collection` + ordered `CollectionItem`), optionally ranked, with URL-synced selection (`?id=`) on the Collections page.

## Why this shape

Collections join to `UserLogs` (not `Media`) so a collection always reflects the user's own logged relationship and survives catalog merges cleanly.

## Shape

- `Collection` & `CollectionItem` models — `server/src/prisma/schema.prisma:263`, `server/src/prisma/schema.prisma:278`
- Service & repository — `server/src/services/collectionService.ts`, `server/src/repositories/collectionRepository.ts`
- Client page & dialogs — `client/src/features/collections/CollectionsSection.tsx`, `client/src/features/collections/AddLogsDialog.tsx`

## Connected to

- **owns:** `CollectionItem` rows
- **owned-by:** [../auth/user.md](../auth/user.md)
- **joins:** [user-log.md](user-log.md)
- **looks-like-but-is-not:** [tag.md](tag.md) — Collections are ordered/named shelves with descriptions; Tags are flat filter labels

## If you change this

- **Hits:** `server/src/services/collectionService.ts`, `server/src/repositories/collectionRepository.ts`, `server/src/services/imports/letterboxdImportService.ts` (imports lists as collections), `client/src/features/collections/`
- **Does not hit:** `Media.details`, `LogEntry`, `SealedLetter`

## Surfaces

| Surface | Role |
|---|---|
| `server/src/api/routes/collectionRoutes.ts` | REST CRUD & item membership |
| `client/src/features/collections/CollectionsSection.tsx` | reads / writes (URL `?id=`) |

## See

- Source: [../../../server/src/prisma/schema.prisma](../../../server/src/prisma/schema.prisma)
- Service: [../../../server/src/services/collectionService.ts](../../../server/src/services/collectionService.ts)
