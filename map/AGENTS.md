# MediaTracker System Map

Walkable architecture catalog for `media-tracker` (Express + Prisma + BullMQ backend; React 19 + Vite + TanStack Query frontend). Source code stays the source of truth; cards cite it and never duplicate it.

## Where to go

| Question | Open |
|---|---|
| How this map works, universes, conventions | [CONTEXT.md](CONTEXT.md) |
| Schema for object & process cards | [_meta/schema.md](_meta/schema.md) |
| Browse domain nouns (models, registries, queue) | [objects/CONTEXT.md](objects/CONTEXT.md) |
| Trace an end-to-end flow (auth, logs, search, imports, refresh) | [processes/CONTEXT.md](processes/CONTEXT.md) |
| Check blast radius before editing X | [effects/CONTEXT.md](effects/CONTEXT.md) |
| Repo operational rules, dev stack, tests | [../AGENTS.md](../AGENTS.md) |

## Name collisions (product vs. code)

| Product / UI term | Code / schema name | Note |
|---|---|---|
| Log | `UserLogs` (Prisma) | One row per `(userId, mediaId)` relationship; no title of its own |
| Entry / Run | `LogEntry` (Prisma) | Dated experience (`startedAt`, `finishedAt`, progress, `edition`) |
| Categories / Genres | `Genre` + `MediaGenre` | Normalized genre table joined onto `Media` |
| Data tab (Settings) | `tab="imports"` (`?tab=imports`) | Holds both **Library Refresh** and **Imports** sections |
| Provider facts | `Media.details` (JSONB) | Strict per-subtype Zod schema; never holds external IDs |
| Cross-provider IDs | `MediaExternalId` | Canonical ID sits on `Media.provider`/`providerId`; aliases live here |
| Sealed letter | `SealedLetter` (Prisma) | Ready rule lives in `server/src/services/letterState.ts` |

## Object clusters

- [objects/media/_index.md](objects/media/_index.md) — `Media`, `MediaExternalId`, `MediaType` & taxonomy (`Genre`, `Creator`)
- [objects/journaling/_index.md](objects/journaling/_index.md) — `UserLogs`, `LogEntry`, `Collection`, `Tag`, `SealedLetter`
- [objects/auth/_index.md](objects/auth/_index.md) — `User`, `RefreshToken`, `UserAPIKey`
- [objects/platform/_index.md](objects/platform/_index.md) — `PROVIDER_REGISTRY`, `JobQueue` (BullMQ / MemoryQueue)
