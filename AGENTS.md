# AGENTS.md

Entry catalog for `media-tracker` (Express + TypeScript + Prisma + BullMQ backend in `server/`; React 19 + Vite + Tailwind v4 + TanStack Query frontend in `client/`).

## Where to go

| Task | Start here |
|---|---|
| Understand domain models, flows, or name collisions | [map/AGENTS.md](map/AGENTS.md) |
| Check blast radius & external consumers before editing | [map/effects/CONTEXT.md](map/effects/CONTEXT.md) |
| Architecture & product decisions | [docs/decisions.md](docs/decisions.md), [docs/architecture.md](docs/architecture.md) |
| UI design system, tokens & layout rules | [client/DESIGN.md](client/DESIGN.md) |
| External provider rules & attribution specs | [client/public/docs/providers.html](client/public/docs/providers.html) |

## Dev Stack

Always pass `--env-file server/.env` (plain `docker compose up` fails on `${POSTGRES_*}` interpolation):
```bash
docker compose --env-file server/.env -f docker-compose.yml -f docker-compose.dev.yml up
```

## Testing & Resource Limits

- **Sequential execution only:** Never run client and server test suites concurrently (host OOM).
- **Client:** `cd client && npx vitest run --maxWorkers 4`
- **Server:**
  ```bash
  cd server && npm run test:unit        # DB-free, parallel
  cd server && npm run test:integration # DB-backed (localhost:5433 via docker-compose.test-db.yml), --runInBand
  ```
- **EACCES `prisma generate` fallback:** If `npm run build` hits `EACCES` on `server/src/generated/`, compile without regenerating Prisma:
  ```bash
  cd server && npx tsc && npx tsc-alias && npx copyfiles -u 2 "src/tests/**/*csv" "src/tests/**/*json" "src/tests/**/*xml" "src/tests/**/*zip" -e "src/tests/fixtures/demo/exports/letterboxd-*-utc.zip" dist/tests/
  ```
  Then run `NODE_ENV=test NODE_OPTIONS=--experimental-vm-modules npx jest --runInBand`.

## Non-Negotiable Rules

- **Commits:** Conventional Commits (`feat(client): ...`, `fix(server): ...`, `docs: ...`, `chore: ...`). Never append co-author, `Signed-off-by`, or AI attribution trailers.
- **Sensitive data:** Never read, parse, or commit the user's personal Letterboxd export files; test only with sanitized fixtures in `server/src/tests/fixtures/` or synthetic inputs.
- **Schema & auth invariants:** Enforced in [map/objects/media/media.md](map/objects/media/media.md), [map/objects/journaling/user-log.md](map/objects/journaling/user-log.md), and [map/objects/auth/refresh-token.md](map/objects/auth/refresh-token.md) (strict `Media.details` Zod schemas, IDs only in `MediaExternalId`, dates/progress only on `LogEntry`, SHA-256 hashed `RefreshToken`, BYOK `UserAPIKey`).
