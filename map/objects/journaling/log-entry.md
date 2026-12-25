---
type: object
cluster: journaling
universe: live
status: verified
verified_at: 2026-12-25
commit: 59e062c
entity: server/src/prisma/schema.prisma
---

# LogEntry ("Entry")

A single dated experience or run attached to a `UserLogs` row (`LogEntry` in Prisma), holding `name`, `startedAt`, `finishedAt`, progress (`progressEpisodes`, `progressChapters`, `progressVolumes`), per-entry `notes`, and `edition`.

## Why this shape

Separating dated runs from `UserLogs` lets one item have multiple reads/watches/playthroughs without duplicating the `Media` or `UserLogs` row. All date sorting and "latest run" lookups go through canonical helpers (`newestEntry`, `sortEntriesNewestFirst`) rather than inspecting raw entry dates ad hoc.

## Shape

- `LogEntry` model — `server/src/prisma/schema.prisma:205`
- Canonical date/ordering helpers (`entryDate`, `compareEntriesNewestFirst`, `sortEntriesNewestFirst`, `newestEntry`, `isOpenEntry`) — `server/src/services/logEntries.ts:11`
- Repository — `server/src/repositories/logEntryRepository.ts`
- Client entry editor & draft rules — `client/src/features/logs/EntryCard.tsx`, `client/src/lib/journalDraft.ts`

## Connected to

- **owns:** none
- **owned-by:** [user-log.md](user-log.md)
- **joins:** none
- **looks-like-but-is-not:** [user-log.md](user-log.md) — `UserLogs` holds status/rating/tags; `LogEntry` holds dates, progress, and `edition`

## If you change this

- **Hits:** `server/src/services/logEntries.ts`, `server/src/services/logService.ts`, `server/src/schemas/logSchemas.ts`, `server/src/services/letterState.ts` (uses latest entry date for `"next_log"` letters), `client/src/lib/journalDraft.ts`, `client/src/features/logs/EntryCard.tsx`
- **Does not hit:** `Media.details`, `Collection`

## Surfaces

| Surface | Role |
|---|---|
| `server/src/services/logService.ts` | reads / writes (atomic save via `PUT /logs/:id`) |
| `client/src/features/logs/LogJournalDialog.tsx` | reads / stages / writes |
| `client/src/features/stats/` | reads (timeline / hours watched) |

## See

- Source: [../../../server/src/prisma/schema.prisma](../../../server/src/prisma/schema.prisma)
- Helpers: [../../../server/src/services/logEntries.ts](../../../server/src/services/logEntries.ts)
