---
type: process
status: verified
verified_at: 2026-12-27
commit: 9a4a319
consumes:
  - ../objects/journaling/user-log.md
  - ../objects/journaling/log-entry.md
  - ../objects/journaling/tag.md
produces:
  - ../objects/journaling/user-log.md
  - ../objects/journaling/log-entry.md
---

# log-journal-save

Stage changes to a log and its dated entries in one dialog and commit them atomically in a single `PUT /logs/:id` request.

## Input → Movement → Output

User edits status, rating, review, tags, and zero or more `LogEntry` cards in `LogJournalDialog`. Client draft logic (`journalDraft.ts`) validates status/date transitions and emits one payload containing both log fields and an `entries` diff. `logService` saves the `UserLogs` row, entries, and tags atomically and returns the updated log.

## Why this shape

One atomic Save prevents partial states where a log's status says "completed" while its entry creation failed, and keeps the same dialog reusable across Logs, Collections, Media, Search, and expanded album/season children.

## Steps

1. Dialog initializes staged draft from the log + entries (`journalDraft.ts`) — `client/src/features/logs/LogJournalDialog.tsx`, `client/src/lib/journalDraft.ts`.
2. User edits entries via `EntryCard` and clicks Save — `client/src/features/logs/EntryCard.tsx`.
3. `PUT /logs/:id` rejects legacy entry keys on the top-level log (`rejectEntryKeys`, `rejectLogTitle`) and validates via Zod — `server/src/api/controllers/logControllers.ts`, `server/src/schemas/logSchemas.ts`.
4. `logService` persists log fields, entry creates/updates/deletes, and tag links, ordering entries via `sortEntriesNewestFirst` — `server/src/services/logService.ts`, `server/src/services/logEntries.ts:27`.
5. Client invalidates TanStack Query caches (`logs`, `medias`, `collections`, `tags`).
6. **Change match…:** From `LogJournalDialog`, any of the 8 provider media types (except TV seasons) can reassign its underlying `Media` via `ReassignMediaDialog` → `POST /logs/:id/reassign` (`logService.reassignMedia`), preserving entries, review, tags, collections, and letters — `client/src/features/logs/ReassignMediaDialog.tsx`, `server/src/services/logService.ts:162`.

## If you change this

- **Hits:** `client/src/features/logs/LogJournalDialog.tsx`, `client/src/lib/journalDraft.ts`, `server/src/services/logService.ts`, `server/src/schemas/logSchemas.ts`, `client/src/hooks/useSearchLogging.tsx`, `client/src/hooks/useExpandedChildren.tsx`
- **Does not hit:** `Media` provider metadata, `PROVIDER_REGISTRY`

## Surfaces

| Surface | Role |
|---|---|
| `client/src/features/logs/LogJournalDialog.tsx` | staged editor (used by 5 features) |
| `server/src/api/routes/logRoutes.ts` | `PUT /logs/:id` |

## See

- Objects: [../objects/journaling/user-log.md](../objects/journaling/user-log.md), [../objects/journaling/log-entry.md](../objects/journaling/log-entry.md)
- Source: [../../server/src/services/logService.ts](../../server/src/services/logService.ts)
