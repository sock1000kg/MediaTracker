---
type: object
cluster: auth
universe: live
status: verified
verified_at: 2026-12-25
commit: 59e062c
entity: server/src/providers/auth.ts
---

# UserAPIKey

Per-user Bring-Your-Own-Key (BYOK) credential (`UserAPIKey`) encrypted at rest with `API_KEY_SECRET` and strictly constrained by the `ApiKeyService` enum (`tmdb`, `rawg`, `bgg`, `steam`).

## Why this shape

External providers requiring API keys are strictly BYOK — `getUserApiKey` never falls back to server environment variables, keeping quota and terms-of-service boundaries per user.

## Shape

- `ApiKeyService` enum & `UserAPIKey` model — `server/src/prisma/schema.prisma:49`, `server/src/prisma/schema.prisma:290`
- Decryption & auth injection (`getUserApiKey`, `getAuthStrategy`) — `server/src/providers/auth.ts:71`
- CRUD repository & service — `server/src/repositories/apiKeyRepository.ts`, `server/src/services/apiKeyService.ts`

## Connected to

- **owns:** none
- **owned-by:** [user.md](user.md)
- **joins:** [../platform/provider-registry.md](../platform/provider-registry.md) (matched via `ProviderEntry.keyService`)
- **looks-like-but-is-not:** `RefreshToken` or server `JWT_*` secrets

## If you change this

- **Hits:** `server/src/prisma/schema.prisma` (migration if adding a service), `server/src/providers/registry.ts`, `server/src/providers/auth.ts`, `server/src/services/mediaRefreshService.ts` (`bulkRefreshMedia` key precheck), `client/src/features/settings/ApiKeysForm.tsx`
- **Does not hit:** keyless providers (Open Library, AniList, MusicBrainz, Cover Art Archive)

## Surfaces

| Surface | Role |
|---|---|
| `server/src/providers/providerFetch.ts` | reads (via `getUserApiKey`) |
| `server/src/services/mediaRefreshService.ts` | reads (via `getAllApiKeys` in bulk refresh) |
| `client/src/features/settings/ApiKeysForm.tsx` | reads (masked) / writes / deletes |

## See

- Source: [../../../server/src/providers/auth.ts](../../../server/src/providers/auth.ts)
- Repository: [../../../server/src/repositories/apiKeyRepository.ts](../../../server/src/repositories/apiKeyRepository.ts)
