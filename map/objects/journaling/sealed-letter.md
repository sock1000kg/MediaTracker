---
type: object
cluster: journaling
universe: live
status: verified
verified_at: 2026-12-25
commit: 59e062c
entity: server/src/services/letterState.ts
---

# SealedLetter

Time-locked or next-log-locked personal note (`SealedLetter`) written to one's future self, optionally linked to a `UserLogs` item.

## Why this shape

The unlock state (`"sealed" | "ready" | "opened"`) is computed purely by `letterState()` so server authorization and UI badges never drift on when a letter can be unsealed (see `docs/decisions.md` §23).

## Shape

- `SealedLetter` model — `server/src/prisma/schema.prisma:224`
- Pure ready-state rule (`letterState`) — `server/src/services/letterState.ts:11`
- Service, repository, routes — `server/src/services/letterService.ts`, `server/src/repositories/letterRepository.ts`, `server/src/api/routes/letterRoutes.ts`
- Client feature — `client/src/features/letters/`

## Connected to

- **owns:** none
- **owned-by:** [../auth/user.md](../auth/user.md)
- **joins:** [user-log.md](user-log.md) (optional `logId`)
- **looks-like-but-is-not:** `UserLogs.notes` or `LogEntry.notes` — sealed letters stay hidden until their unlock condition is met

## If you change this

- **Hits:** `server/src/services/letterState.ts`, `server/src/services/letterService.ts`, `client/src/features/letters/`, `client/src/pages/useNavGlance.ts` (nav badge)
- **Does not hit:** `Media`, `Collection`, `JobQueue`

## Surfaces

| Surface | Role |
|---|---|
| `server/src/services/letterService.ts` | reads / writes / unseals |
| `client/src/features/letters/` | reads / writes / unseals |

## See

- Source: [../../../server/src/services/letterState.ts](../../../server/src/services/letterState.ts)
- Decision record: [../../../docs/decisions.md](../../../docs/decisions.md)
