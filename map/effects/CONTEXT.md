# Change-Impact Index

Before editing a subsystem, open the listed cards first. Cards own the detailed `Hits` / `Does not hit` waterfalls; if this index disagrees with a card, fix the card.

## Internal blast radius

| If you are changing… | Open these cards first |
|---|---|
| `Media` columns, `Media.details` JSONB, covers, or subtypes | [../objects/media/media.md](../objects/media/media.md), [../objects/media/media-external-id.md](../objects/media/media-external-id.md), [../processes/provider-refresh.md](../processes/provider-refresh.md) |
| External provider rules, rate limits, attribution, or adding a provider | [../objects/platform/provider-registry.md](../objects/platform/provider-registry.md), [../objects/auth/user-api-key.md](../objects/auth/user-api-key.md), [../processes/search-and-log.md](../processes/search-and-log.md), [../processes/png-export.md](../processes/png-export.md) |
| Logs, entries, progress fields, status rules, or `LogJournalDialog` | [../objects/journaling/user-log.md](../objects/journaling/user-log.md), [../objects/journaling/log-entry.md](../objects/journaling/log-entry.md), [../processes/log-journal-save.md](../processes/log-journal-save.md) |
| Imports, BullMQ jobs, `GET /jobs`, or Settings → Data tab | [../objects/platform/job-queue.md](../objects/platform/job-queue.md), [../processes/provider-import.md](../processes/provider-import.md), [../processes/provider-refresh.md](../processes/provider-refresh.md) |
| Shareable PNG exports or `GET /media/image-proxy` cover hosts | [../processes/png-export.md](../processes/png-export.md), [../objects/platform/provider-registry.md](../objects/platform/provider-registry.md) |
| Home tab, Recent Activity inbox, or `User.preferences.handles` | [../processes/recent-activity-inbox.md](../processes/recent-activity-inbox.md), [../objects/auth/user.md](../objects/auth/user.md), [../objects/platform/provider-registry.md](../objects/platform/provider-registry.md) |
| Auth, cookies, CORS, `APP_DOMAIN`, or `RefreshToken` | [../objects/auth/user.md](../objects/auth/user.md), [../objects/auth/refresh-token.md](../objects/auth/refresh-token.md), [../processes/auth-session.md](../processes/auth-session.md) |
| Collections, Tags, Genres, or Sealed Letters | [../objects/journaling/collection.md](../objects/journaling/collection.md), [../objects/journaling/tag.md](../objects/journaling/tag.md), [../objects/media/media-type-and-taxonomy.md](../objects/media/media-type-and-taxonomy.md), [../objects/journaling/sealed-letter.md](../objects/journaling/sealed-letter.md) |

## External consumers (outside this repo)

Changes to env vars, Docker image tags, build outputs, or cookie/CORS contracts can silently break these external deployments:

| External consumer | What it depends on in this repo |
|---|---|
| **Cloudflare Pages** (`main` prod & `develop` preview) | Root dir `client`, build `npm run build`, output `dist`, build-time env `VITE_API_URL` (separate Production vs. Preview scopes in CF dashboard), PWA files in `client/public/` |
| **Homelab K8s prod & dev overlays** (`/home/dat/projects/homelab/k8s/overlays/{prod,dev}/apps/media-tracker/`) | Backend Docker image (`docker-publish.yml` / `docker-publish-not-main.yaml`) and runtime env vars: `APP_DOMAIN`, `ALLOWED_CORS`, `DATABASE_URL`, `REDIS_URL`, `JWT_KEY_SECRET`, `JWT_REFRESH_SECRET`, `API_KEY_SECRET`, `REGISTER_KEY` |
