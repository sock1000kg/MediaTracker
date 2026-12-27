# System Map Schema

Closed set of card types and naming rules for `map/`.

## File naming

- Kebab-case slugs (`user-log.md`, `provider-refresh.md`).
- Generated indexes are `_index.md` (written by `map/_tools/index.py`, never hand-edited).

## Card types

### `type: object` (from `../_templates/object.md`)

Frontmatter fields:
- `type: object`
- `cluster`: `media` | `journaling` | `auth` | `platform`
- `universe`: `live` | `leftover` | `ghost`
- `status`: `stub` | `verified` | `stale`
- `verified_at`: `YYYY-MM-DD` (required when `status: verified`)
- `commit`: short git SHA (required when `status: verified`)
- `entity`: repo-relative path to the owning source file

Required sections: one-sentence summary, `## Why this shape`, `## Shape` (with `path:line` citations), `## Connected to`, `## If you change this` (`Hits` / `Does not hit`, first-order only), `## Surfaces`, `## See`.

### `type: process` (from `../_templates/process.md`)

Frontmatter fields:
- `type: process`
- `status`: `stub` | `verified` | `stale`
- `verified_at`: `YYYY-MM-DD`
- `commit`: short git SHA
- `consumes`: list of relative links or slugs of object cards
- `produces`: list of relative links or slugs of object cards

Required sections: one-sentence movement, `## Input → Movement → Output`, `## Why this shape`, `## Steps` (with `path:line` citations), `## If you change this` (`Hits` / `Does not hit`), `## Surfaces`, `## See`.
