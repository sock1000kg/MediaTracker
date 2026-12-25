---
type: process
status: verified
verified_at: 2026-12-25
commit: 59e062c
consumes:
  - ../objects/auth/user.md
  - ../objects/auth/refresh-token.md
produces:
  - ../objects/auth/refresh-token.md
---

# auth-session

Authenticate a user, issue a short-lived access JWT + hashed `HttpOnly` refresh cookie, rotate on 401, and revoke on logout.

## Input → Movement → Output

Credentials or an `HttpOnly` `refreshToken` cookie enter `/auth/*` routes. `authService` verifies passwords with async `bcrypt` (or SHA-256 hashes the refresh token via `hashRefreshToken`), rotates the `RefreshToken` row, and sets/clears the cookie using `COOKIES_OPTIONS` / `CLEAR_COOKIE_OPTIONS`. The client receives `{ accessToken }` in JSON and stores it in `localStorage`, while the browser stores the refresh cookie scoped to `APP_DOMAIN`.

## Why this shape

Separating a short-lived JWT in `localStorage` from a hashed `HttpOnly` `SameSite=Lax` refresh cookie prevents DB leaks from becoming active sessions and keeps refresh tokens out of JS while working across subdomains (`APP_DOMAIN`).

## Steps

1. `POST /auth/login` or `POST /auth/register` validates input (`timingSafeEqual` on `REGISTER_KEY` if set) and hashes passwords via async `bcrypt` — `server/src/services/authService.ts`.
2. `saveRefreshToken` hashes the token with SHA-256 (`hashRefreshToken`) before persisting `RefreshToken` — `server/src/repositories/authRepository.ts:5`.
3. `authControllers` sets the `refreshToken` cookie with `sameSite: "lax"` and `domain: process.env.APP_DOMAIN` in production — `server/src/api/controllers/authControllers.ts:8`.
4. On `401`, `apiFetch` calls `POST /auth/refresh` with `credentials: "include"`, updates `accessToken`, and retries once — `client/src/api/clientWrapper.ts`.
5. `POST /auth/logout` deletes the hashed token and clears the cookie via `CLEAR_COOKIE_OPTIONS` — `server/src/api/controllers/authControllers.ts:14`.

## If you change this

- **Hits:** `server/src/api/controllers/authControllers.ts`, `server/src/api/controllers/userController.ts`, `server/src/services/authService.ts`, `server/src/repositories/authRepository.ts`, `client/src/api/clientWrapper.ts`, external K8s env `APP_DOMAIN` and `ALLOWED_CORS`
- **Does not hit:** `UserAPIKey`, `Media`, `JobQueue`

## Surfaces

| Surface | Role |
|---|---|
| `server/src/api/routes/authRoutes.ts` | `/auth/login`, `/auth/register`, `/auth/refresh`, `/auth/logout` |
| `client/src/pages/auth/` & `client/src/api/clientWrapper.ts` | login UI & transparent 401 refresh |

## See

- Objects: [../objects/auth/user.md](../objects/auth/user.md), [../objects/auth/refresh-token.md](../objects/auth/refresh-token.md)
- Source: [../../server/src/api/controllers/authControllers.ts](../../server/src/api/controllers/authControllers.ts)
