---
type: object
cluster: journaling
universe: live
status: verified
verified_at: 2026-12-25
commit: 59e062c
entity: server/src/prisma/schema.prisma
---

# UserLogs ("Log")

User's relationship with a single `Media` item (`UserLogs` in Prisma, "Log" in UI/API): holds `status`, one `rating`, overall `notes`/review, tags, and collections.

## Why this shape

A `UserLogs` row represents the durable relationship with an item — it has no title of its own (it renders `media.title`) and never holds dates or progress. Separating durable state (`UserLogs`) from dated experiences ([log-entry.md](log-entry.md)) allows re-reads/re-watches without overwriting history.

## Shape

- `LogStatus` enum & `UserLogs` model (unique `(userId, mediaId)`) — `server/src/prisma/schema.prisma:42`, `server/src/prisma/schema.prisma:182`
- Atomic log + entries save (`PUT /logs/:id`) — `server/src/services/logService.ts`
- Staged journal dialog state & status rules — `client/src/lib/journalDraft.ts`, `client/src/features/logs/LogJournalDialog.tsx`
- Merge helper on Goodreads→Open Library promotion (`mergeUserLogInto`) — `server/src/services/mediaMergeService.ts:37`

## Connected to

- **owns:** [log-entry.md](log-entry.md), [sealed-letter.md](sealed-letter.md) (via `logId`)
- **owned-by:** [../auth/user.md](../auth/user.md)
- **joins:** [../media/media.md](../media/media.md), [tag.md](tag.md) (`LogTag`), [collection.md](collection.md) (`CollectionItem`)
- **looks-like-but-is-not:** [log-entry.md](log-entry.md) — dates (`startedAt`, `finishedAt`), progress (`progressEpisodes`, `progressChapters`, `progressVolumes`), `playtimeMinutes`, and `edition` live on `LogEntry`, never on `UserLogs`

## If you change this

- **Hits:** `server/src/services/logService.ts`, `server/src/repositories/logsRepository.ts`, `server/src/schemas/logSchemas.ts`, `server/src/services/mediaMergeService.ts`, `client/src/features/logs/`, `client/src/features/stats/`
- **Does not hit:** `Media` catalog metadata, `RefreshToken`

## Surfaces

| Surface | Role |
|---|---|
| `server/src/services/logService.ts` | reads / writes |
| `client/src/features/logs/LogJournalDialog.tsx` | reads / writes (staged atomic save) |
| `client/src/features/stats/` | reads (aggregations & `StatsPile`) |

## See

- Source: [../../../server/src/prisma/schema.prisma](../../../server/src/prisma/schema.prisma)
- Service: [../../../server/src/services/logService.ts](../../../server/src/services/logService.ts)
