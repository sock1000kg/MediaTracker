---
type: object
cluster: auth
universe: live
status: verified
verified_at: 2026-12-25
commit: 59e062c
entity: server/src/repositories/authRepository.ts
---

# RefreshToken

Persisted session token (`RefreshToken`) stored strictly as a SHA-256 hex digest (`tokenHash`) and delivered to browsers as an `HttpOnly`, `SameSite=Lax` cookie scoped to `APP_DOMAIN`.

## Why this shape

Hashing refresh tokens before storage means a DB leak cannot be replayed into active sessions. Scoping the cookie to `APP_DOMAIN` in production enables cross-subdomain auth (e.g. `media-tracker.sock1000kg.io.vn` ↔ `media-tracker-api.sock1000kg.io.vn`) without hardcoding hostnames in source.

## Shape

- `RefreshToken` model (`tokenHash`, `userId`, `expiresAt`) — `server/src/prisma/schema.prisma:302`
- SHA-256 hashing & DB queries (`hashRefreshToken`, `saveRefreshToken`, `findRefreshToken`, `deleteRefreshToken`) — `server/src/repositories/authRepository.ts:5`
- Cookie options (`COOKIES_OPTIONS`, `CLEAR_COOKIE_OPTIONS`, `APP_DOMAIN`) — `server/src/api/controllers/authControllers.ts:8`

## Connected to

- **owns:** none
- **owned-by:** [user.md](user.md)
- **joins:** none
- **looks-like-but-is-not:** short-lived JWT `accessToken` (stateless, stored in client `localStorage`, never stored in Postgres)

## If you change this

- **Hits:** `server/src/api/controllers/authControllers.ts`, `server/src/api/controllers/userController.ts`, `server/src/services/authService.ts`, `client/src/api/clientWrapper.ts`, external K8s env `APP_DOMAIN` and `ALLOWED_CORS`
- **Does not hit:** `UserAPIKey`, `Media`, `UserLogs`

## Surfaces

| Surface | Role |
|---|---|
| `server/src/services/authService.ts` | reads / writes (rotation & revocation) |
| `server/src/api/controllers/authControllers.ts` | sets / clears `refreshToken` cookie |
| `client/src/api/clientWrapper.ts` | triggers `/auth/refresh` on 401 |

## See

- Source: [../../../server/src/repositories/authRepository.ts](../../../server/src/repositories/authRepository.ts)
- Cookie config: [../../../server/src/api/controllers/authControllers.ts](../../../server/src/api/controllers/authControllers.ts)
