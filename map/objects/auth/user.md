---
type: object
cluster: auth
universe: live
status: verified
verified_at: 2026-12-27
commit: 9a4a319
entity: server/src/prisma/schema.prisma
---

# User

Account record (`User`) owning logs, collections, tags, sealed letters, BYOK API keys, and refresh sessions.

## Why this shape

All user-owned domain records scope strictly by `userId` (extracted via `requireUserId(req)` at controller boundaries). Passwords use async `bcrypt` (cost 12 in prod, 4 in `NODE_ENV=test`); optional registration gating uses `timingSafeEqual` on `REGISTER_KEY`.

## Shape

- `User` model — `server/src/prisma/schema.prisma:56`
- Account & profile management (`preferences` includes `theme`, `defaultTab` incl. `home`, `hideLogged`, `defaultSort`, `hideCategories`, and `handles` for `listenbrainz`/`steam`/`anilist`) — `server/src/services/userService.ts`, `server/src/schemas/userSchemas.ts`
- Controller auth guard (`requireUserId`) — `server/src/api/controllers/requireUserId.ts`
- Demo account reset & env key sync on startup — `server/src/services/demoService.ts`, `server/src/queue/handlers/demoReset.ts`, `server/src/tests/seed.ts`

## Connected to

- **owns:** [../journaling/user-log.md](../journaling/user-log.md), [../journaling/collection.md](../journaling/collection.md), [../journaling/tag.md](../journaling/tag.md), [../journaling/sealed-letter.md](../journaling/sealed-letter.md), [user-api-key.md](user-api-key.md), [refresh-token.md](refresh-token.md)
- **owned-by:** none
- **joins:** none
- **looks-like-but-is-not:** `RefreshToken` — revoking sessions does not delete or mutate `User`

## If you change this

- **Hits:** `server/src/services/authService.ts`, `server/src/services/userService.ts`, `server/src/repositories/userRepository.ts`, `server/src/services/demoService.ts`, `client/src/features/settings/UserSettingsForm.tsx`
- **Does not hit:** shared provider `Media` rows

## Surfaces

| Surface | Role |
|---|---|
| `server/src/services/authService.ts` | reads / writes (register, login) |
| `server/src/services/userService.ts` | reads / writes (profile, delete account) |
| `client/src/features/settings/UserSettingsForm.tsx` | reads / writes |

## See

- Source: [../../../server/src/prisma/schema.prisma](../../../server/src/prisma/schema.prisma)
- User service: [../../../server/src/services/userService.ts](../../../server/src/services/userService.ts)
