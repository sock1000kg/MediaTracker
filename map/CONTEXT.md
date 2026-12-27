# How to walk this map

One job: orient a cold agent to the MediaTracker System Map without loading the whole repo.

## Universes

| Universe | Meaning | Current areas |
|---|---|---|
| `live` | Active production path; implement and cite against these | `server/src/`, `client/src/`, `client/public/`, `docs/`, `docker-compose*.yml`, `.github/workflows/` |
| `leftover` | Still on disk, not the active deploy path | `client/nginx.conf`, `client/dockerfile` (`production` stage; frontend deploys via Cloudflare Pages) |
| `ghost` | Named/aspirational, not wired | None tracked |

## Reading order

1. Start at [AGENTS.md](AGENTS.md) for name collisions and cluster links.
2. Open [effects/CONTEXT.md](effects/CONTEXT.md) before editing to see which cards to read first.
3. Open only the 1–3 object or process cards relevant to your task, then follow their `See` links to source files.
4. Never slurp all of `objects/` or `processes/` at once.

## Maintenance

- Rebuild generated cluster indexes after adding or editing cards:
  ```bash
  python3 -I map/_tools/index.py map/objects/media
  python3 -I map/_tools/index.py map/objects/journaling
  python3 -I map/_tools/index.py map/objects/auth
  python3 -I map/_tools/index.py map/objects/platform
  ```
- Verify all links resolve:
  ```bash
  python3 -I map/_tools/links.py map
  ```
- Only set `status: verified` with a `verified_at` date, `commit` SHA, and `path:line` citations checked against source.
