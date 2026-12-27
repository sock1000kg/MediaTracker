---
type: object
cluster: journaling
universe: live
status: verified
verified_at: 2026-12-25
commit: 59e062c
entity: server/src/prisma/schema.prisma
---

# Tag

User-defined flat label (`Tag` + `LogTag` join) attached to `UserLogs` for personal filtering and grouping.

## Why this shape

Keeping user tags completely separate from provider genres (`Genre`) ensures provider metadata refreshes can freely replace `MediaGenre` without ever overwriting the user's personal tags.

## Shape

- `Tag` & `LogTag` models — `server/src/prisma/schema.prisma:240`, `server/src/prisma/schema.prisma:253`
- Service & repository — `server/src/services/tagService.ts`, `server/src/repositories/tagRepository.ts`
- Settings management UI — `client/src/features/settings/TagsManagementForm.tsx`

## Connected to

- **owns:** `LogTag` rows
- **owned-by:** [../auth/user.md](../auth/user.md)
- **joins:** [user-log.md](user-log.md)
- **looks-like-but-is-not:** [../media/media-type-and-taxonomy.md](../media/media-type-and-taxonomy.md) (`Genre`) — Genres come from providers on `Media`; Tags are user-owned on `UserLogs`

## If you change this

- **Hits:** `server/src/services/tagService.ts`, `server/src/services/logService.ts`, `client/src/features/settings/TagsManagementForm.tsx`, `client/src/features/logs/`
- **Does not hit:** `Media`, `Genre`, `Collection`

## Surfaces

| Surface | Role |
|---|---|
| `server/src/api/routes/tagRoutes.ts` | REST CRUD |
| `client/src/features/settings/TagsManagementForm.tsx` | reads / writes / deletes |
| `client/src/features/logs/LogJournalDialog.tsx` | attaches tags to logs |

## See

- Source: [../../../server/src/prisma/schema.prisma](../../../server/src/prisma/schema.prisma)
- Service: [../../../server/src/services/tagService.ts](../../../server/src/services/tagService.ts)
