---
type: object
cluster: platform
universe: live
status: verified
verified_at: 2026-12-27
commit: 9a4a319
entity: server/src/providers/registry.ts
---

# PROVIDER_REGISTRY

Central server registry (`PROVIDER_REGISTRY`) defining host, rate limiter, batch size, timeout, retry policy, BYOK auth scheme, and storage rule for every external provider (`musicbrainz`, `coverartarchive`, `openlibrary`, `anilist`, `tmdb`, `rawg`, `steam`, `bgg`, `listenbrainz`).

## Why this shape

Every outbound provider call routes through `providerFetch`, which enforces the registry's `RateLimiter`, timeout, retry policy, and BYOK auth automatically. To add a provider, add a registry entry first; a docs drift test checks `rateDisplay` against `client/public/docs/providers.html`.

## Shape

- Registry definitions (`PROVIDER_REGISTRY`, `ProviderName`, `getStorageProviderForSource`) — `server/src/providers/registry.ts:49`
- Unified HTTP client (`providerFetch`, 65s `Retry-After` cap, maps `401`/`403` from keyed providers to `400 Invalid <Provider> API key`) — `server/src/providers/providerFetch.ts:49`
- BYOK auth injection (`getUserApiKey`, `getAuthStrategy`) — `server/src/providers/auth.ts:71`
- Client attribution & outgoing links — `client/src/lib/providers.ts`, `client/src/lib/providerLinks.ts`

## Connected to

- **owns:** per-provider `RateLimiter` instances (`server/src/services/search/rateLimiter.ts`)
- **owned-by:** none
- **joins:** [../auth/user-api-key.md](../auth/user-api-key.md) (`keyService`), [../media/media.md](../media/media.md) (`Media.provider`)
- **looks-like-but-is-not:** `client/src/lib/providers.ts` — client registry only holds display metadata/URLs, never rate limiters or keys

## If you change this

- **Hits:** `server/src/providers/providerFetch.ts`, `server/src/services/search/*`, `server/src/services/mediaRefreshService.ts`, `server/src/services/activityFeedService.ts`, `server/src/services/imageProxyService.ts` (cover host allowlist & limiters), `client/public/docs/providers.html` (docs drift test), `client/src/lib/providers.ts`
- **Does not hit:** `UserLogs`, `Collection`, `SealedLetter`

## Surfaces

| Surface | Role |
|---|---|
| `server/src/services/search/*` | reads (via `providerFetch`) |
| `server/src/services/mediaRefreshService.ts` | reads (`getStorageProviderForSource`, `keyService`) |
| `client/public/docs/providers.html` | public attribution & rate-limit spec |

## See

- Source: [../../../server/src/providers/registry.ts](../../../server/src/providers/registry.ts)
- Fetch wrapper: [../../../server/src/providers/providerFetch.ts](../../../server/src/providers/providerFetch.ts)
