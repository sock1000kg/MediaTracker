---
type: process
status: verified
verified_at: 2026-12-26
commit: e085693
consumes:
  - ../objects/media/media.md
  - ../objects/journaling/user-log.md
  - ../objects/journaling/collection.md
  - ../objects/platform/provider-registry.md
produces: []
---

# png-export

Render shareable Stats Recap cards and Collection Posters onto HTML5 Canvas 2D with direct-CORS-first cover loading and an authenticated SSRF-safe server image proxy fallback.

## Input → Movement → Output

Logs (for Stats Recap) or a `CollectionDetail` (for Collection Poster) enter `buildRecapData` or `buildCollectionPosterData`. `loadCoverImages` loads up to 4 covers concurrently by trying browser `crossOrigin="anonymous"` first and falling back to `GET /media/image-proxy?url=...`. `renderRecapCanvas` or `renderCollectionPosterCanvas` draws the Library Checkout Card directly at 1080px width and downloads the untainted PNG.

## Why this shape

Direct Canvas 2D avoids DOM-capture bugs with Tailwind v4 `oklch` colors and Safari `<foreignObject>` limits, while direct-CORS-first reuses browser cache for CORS-enabled CDNs and falls back to the allowlisted, DNS-checked server proxy only for non-CORS hosts.

## Steps

1. Modal (`StatsRecapDialog` or `CollectionPosterDialog`) computes pure export data via `buildRecapData` or `buildCollectionPosterData` — `client/src/lib/recapExport.ts`, `client/src/lib/collectionExport.ts`.
2. `loadCoverImages` fetches cover candidates (`coverCandidates`) with max concurrency 4: tries direct `HTMLImageElement` (`crossOrigin="anonymous"`), then falls back to `apiFetchBlob("/media/image-proxy?url=...")` — `client/src/lib/exportCanvas.ts`, `client/src/api/clientWrapper.ts`.
3. `GET /media/image-proxy` (`proxyMediaImage`, mounted before `/:id`) delegates to `fetchProxiedImage` — `server/src/api/routes/mediaRoutes.ts`, `server/src/api/controllers/mediaController.ts`.
4. `fetchProxiedImage` enforces HTTPS host allowlist, public DNS IP check (blocks loopback/private/link-local IPv4 & IPv6 on every hop), up to 3 validated redirects (upgrading `http://archive.org` to `https`), `PROVIDER_REGISTRY` rate limiters, `image/*` check (blocks SVG), and a 5 MB streaming cap — `server/src/services/imageProxyService.ts`.
5. Canvas renders directly with `EXPORT_PALETTES` and `DUDE_GRID` (`client/src/lib/dude.ts`) and exports via `downloadCanvasPng`.

## If you change this

- **Hits:** `server/src/services/imageProxyService.ts`, `server/src/api/routes/mediaRoutes.ts`, `client/src/lib/exportCanvas.ts`, `client/src/lib/recapExport.ts`, `client/src/lib/collectionExport.ts`, `client/src/features/stats/StatsRecapDialog.tsx`, `client/src/features/collections/CollectionPosterDialog.tsx`
- **Does not hit:** Postgres schema, `JobQueue`, `RefreshToken`

## Surfaces

| Surface | Role |
|---|---|
| `server/src/api/routes/mediaRoutes.ts` | `GET /media/image-proxy` |
| `client/src/features/stats/StatsRecapDialog.tsx` | Stats recap preview & download |
| `client/src/features/collections/CollectionPosterDialog.tsx` | Collection poster preview & download |

## See

- Objects: [../objects/platform/provider-registry.md](../objects/platform/provider-registry.md), [../objects/media/media.md](../objects/media/media.md)
- Source: [../../server/src/services/imageProxyService.ts](../../server/src/services/imageProxyService.ts)
