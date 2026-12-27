---
type: process
status: verified
verified_at: 2026-12-27
commit: 9a4a319
consumes:
  - ../objects/auth/user.md
  - ../objects/auth/user-api-key.md
  - ../objects/platform/provider-registry.md
  - ../objects/journaling/user-log.md
produces:
  - ../objects/media/media.md
  - ../objects/journaling/user-log.md
---

# recent-activity-inbox

Fetch unlogged recent activity from ListenBrainz, Steam, and AniList using handles stored in `User.preferences.handles`, deduplicate against the user's logs, and let users log any item in one click on Home.

## Input → Movement → Output

`GET /activity/recent` reads `User.preferences.handles` (`listenbrainz`, `steam`, `anilist`). `activityFeedService` queries each configured source in parallel via `providerFetch` with `Promise.allSettled`, marks `alreadyLogged` against the user's `UserLogs` (by `MediaExternalId` or normalized `(mediaType, title)`), and returns `{ items, sources }`. `HomeSection` displays a round-robin "In progress" shelf plus the filtered inbox where clicking **Log** opens `LogJournalDialog` pre-filled via `useSearchLogging`.

## Why this shape

Pulling recent activity into an opt-in inbox avoids polluting `UserLogs` with automatic scrobbles, isolates partial provider outages per source, and reuses `useSearchLogging` + `PUT /media/media-log` so logging an inbox item follows the exact same validation and enrichment path as search.

## Steps

1. User configures handles under Settings → User → Connected handles (`UserSettingsForm.tsx`), saving via `usePreferences().updatePrefsAsync({ handles })`, which invalidates `["activity", "recent"]` on success — `client/src/hooks/usePreferences.ts`.
2. `HomeSection` queries `GET /activity/recent` (`staleTime: 5m`) via `fetchRecentActivityQueryOptions` — `client/src/features/home/HomeSection.tsx`, `client/src/queryOptions/activityQueryOptions.ts`.
3. `activityFeedService.getRecentActivity` runs `fetchListenBrainzRecent` (groups listens into albums/tracks), `fetchSteamRecent` (`resolveSteamId` + `GetRecentlyPlayedGames`), and `fetchAniListRecent` (GraphQL `UPDATED_TIME_DESC`) in parallel via `providerFetch` — `server/src/services/activityFeedService.ts`.
4. `HomeSection` hides `alreadyLogged` items by default (with a `"Show logged"` toggle) and scopes partial-error / `missing_key` notices to the active source filter.
5. Clicking **Log** invokes `useSearchLogging(logs, [activityQueryKey]).openLog(item.mediaResult)` — `client/src/hooks/useSearchLogging.tsx`.

## If you change this

- **Hits:** `server/src/services/activityFeedService.ts`, `server/src/api/routes/activityRoutes.ts`, `server/src/schemas/userSchemas.ts`, `server/src/providers/registry.ts`, `client/src/features/home/HomeSection.tsx`, `client/src/features/settings/UserSettingsForm.tsx`, `client/src/hooks/usePreferences.ts`
- **Does not hit:** `JobQueue`, `Collection`, `SealedLetter`, `RefreshToken`

## Surfaces

| Surface | Role |
|---|---|
| `server/src/api/routes/activityRoutes.ts` | `GET /activity/recent` |
| `client/src/features/home/HomeSection.tsx` | Home tab (`/homepage/home`) |
| `client/src/features/settings/UserSettingsForm.tsx` | Connected handles form |

## See

- Objects: [../objects/auth/user.md](../objects/auth/user.md), [../objects/platform/provider-registry.md](../objects/platform/provider-registry.md)
- Source: [../../server/src/services/activityFeedService.ts](../../server/src/services/activityFeedService.ts)
