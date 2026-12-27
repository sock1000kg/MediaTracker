# Architectural Decisions & Quirks

This document records deliberate design decisions, constraints, and provider quirks across `media-tracker`. It serves to explain behaviors that might look unexpected or confusing at first glance.

---

## 1. Per-User Provider Keys (No Server Env Fallback)

- **Code:** `server/src/services/apiKeyService.ts`, `server/src/services/search/tmdbSearchService.ts` (`getUserApiKey`), `server/src/services/search/rawgSearchService.ts` (`getUserApiKey`), `server/src/services/search/bggSearchService.ts` (`getUserApiKey`).
- **Context & Why:** All external metadata provider API keys (TMDB, RAWG, BoardGameGeek) are configured per user in user settings and encrypted at rest in the database. There is **no fallback** to server environment variables. An earlier fallback for Last.fm was removed because API keys represent individual client applications under distinct provider rate limits and terms of service. Sharing a single server-wide key across multiple untrusted users risks account termination, quotas exhaustion, and privacy leaks.

---

## 2. UUID v7 Identifiers (Never Sorted by ID Alone)

- **Code:** `server/src/prisma/schema.prisma` (`@default(uuid(7))`), `server/src/repositories/` (`mediaRepository.ts`, `logsRepository.ts`).
- **Context & Why:** Entities use UUID v7 to maintain temporal locality in PostgreSQL B-tree indexes, improving insert and lookup performance over random UUID v4. However, application queries should **never order by `id` alone** when chronological or creation ordering is required. Sub-millisecond generation batches or slight NTP clock variations can yield non-strictly-increasing IDs. Always order explicitly by `created_at`, `logged_at`, or `updated_at`, utilizing `id` strictly as a deterministic tie-breaker.

---

## 3. Statuses: Four Lowercase Canonical Values

- **Code:** `server/src/schemas/logSchemas.ts`, `server/src/utilities.ts` (`sanitizeStatus`), `client/src/lib/logStatus.ts`.
- **Context & Why:** All log statuses across the entire system are strictly normalized to four lowercase tokens:
  - `completed`
  - `in progress`
  - `wishlist`
  - `dropped`
  External import sources (Letterboxd, Goodreads, MyAnimeList) and UI selectors map their various source statuses into these canonical values upon intake.

---

## 4. TMDB 6-Month Refresh and Purge Rules

- **Code:** `server/src/services/mediaRefreshService.ts`, `server/src/queue/handlers/tmdbRefresh.ts`, `server/src/services/search/tmdbSearchService.ts`.
- **Context & Why:** Media metadata fetched from TMDB is cached indefinitely to minimize external API consumption. A refresh is only attempted if `refreshCheckedAt` is older than 6 months (180 days). If TMDB reports that an item was deleted or returns a 404, the record is **not hard-deleted** (hard deletes would cascade and delete user history/logs). Instead, the item is stamped with `purgedAt`, freezing its metadata while keeping user logs intact and preventing subsequent refresh queue jobs.

---

## 5. BoardGameGeek (BGG) Data Stored Exactly as Received

- **Code:** `server/src/services/search/bggSearchService.ts`, `server/src/schemas/search/bggSchemas.ts`.
- **Context & Why:** BoardGameGeek's XMLAPI2 provides rich, nested board game structures (player counts, recommended player counts, playtimes, primary and alternate titles, categories, mechanics). Rather than discarding fields in an aggressive lossy normalization, BGG responses are preserved faithfully in media metadata as received from the API, ensuring detailed game specs remain available to the client without requiring repeat network roundtrips.

---

## 6. Music Covers from Cover Art Archive Release Groups, Not Last.fm

- **Code:** `server/src/services/search/musicBrainzClient.ts` (`fetchCoverArtArchiveCover`).
- **Context & Why:** Album artwork is retrieved directly from the Cover Art Archive (`coverartarchive.org/release-group/{mbid}/front`) rather than Last.fm. Last.fm album images frequently suffer from inconsistent licensing constraints, low resolution, or missing dimensions. The Cover Art Archive is open, community-curated, reliably keyed by MusicBrainz release-group UUIDs, and provides high-resolution front covers.

---

## 7. MusicBrainz Shared 1 req/s Limiter & "Failure Never Erases"

- **Code:** `server/src/services/search/musicBrainzClient.ts`.
- **Context & Why:** MusicBrainz enforces strict rate limits (no more than 1 request per second per IP, with a mandatory meaningful `User-Agent`). All MusicBrainz client requests share a single in-process `RateLimiter` instance.
  Furthermore, the rule **"failure never erases"** is enforced: if an external MusicBrainz query times out, fails, or cannot locate updated cover art, existing media covers and metadata are preserved untouched. The entity's `coverResolvedAt` or `mbSyncedAt` timestamp is updated to record that resolution was attempted, avoiding infinite backfill retry loops while guaranteeing data is never wiped by transient network failures.

---

## 8. Music from MusicBrainz Only (Last.fm Removed 2026-12-01)

- **Code:** `server/src/services/search/musicBrainzSearchService.ts` (`MusicBrainzSearchService`, `musicBrainzSearchService`), `server/src/services/search/musicBrainzClient.ts`.
- **Context & Why:** From 1 December 2026 Last.fm only serves API keys whose owner pays for Pro (scrobbling excepted), so every music search failed. Last.fm was only the search box: everything stored already came from MusicBrainz. Search now uses MusicBrainz release-group and recording search (no key, 1 req/s shared), covers come from the Cover Art Archive, album search leaves out singles (their songs are found in track search) and labels each release with its MusicBrainz type (Album, EP, plus tags such as Live or Compilation), and the `lastfm` API key service was dropped. The `lastfm` id source stays in the schema for history; on 2026-12-01 every Last.fm row was converted to MusicBrainz and the conversion code was removed. Trade-off: MusicBrainz ranks by text relevance, not popularity, so loose queries can rank obscure releases first.

---

## 9. Comics Support Removed

- **Code:** `server/src/prisma/schema.prisma`, `client/src/pages/sections/`.
- **Context & Why:** Comic book tracking was originally considered but was explicitly removed from the codebase. Comic metadata providers (e.g. Comic Vine) have restrictive API policies, spotty free tiers, and massive semantic overlap with Manga. To keep the schema and user experience focused and maintainable, media tracking centers on books, movies, tv, anime, manga, video games, music, and board games.

---

## 10. AniList Sync Dropped

- **Code:** Dropped task documentation (`.relayer/dropped/task43-anilist-sync.md`), `server/src/services/search/anilistSearchService.ts`.
- **Context & Why:** Full two-way AniList synchronization was evaluated and deliberately dropped. Full sync requires complex OAuth2 credential handling, continuous polling/webhooks, and token renewals with strict rate-limit hazards. The system instead supports fast, unauthenticated AniList search for manual logging, alongside file-based import for MyAnimeList XML exports.

---

## 11. Demo Account Restrictions & Weekly Reset

- **Code:** `server/src/services/demoService.ts` (`ensureNotDemo`, `resetDemoUser`), `server/src/queue/handlers/demoReset.ts`, `server/scripts/build-demo-fixture.ts`.
- **Context & Why:** The demo account (`demo` / `demoPassword123`) exists for public preview without registration. To protect the deployment:
  - Demo users cannot alter passwords, modify email/account credentials, or manage real API keys (guarded via `demoService.ensureNotDemo`).
  - A scheduled weekly reset wipes demo logs and resets the demo user's state to a deterministic baseline (`server/src/tests/fixtures/demo/demo-media.json`).

---

## 12. Seeds Run on Every Start (and Two-Replica Seed Race)

- **Code:** `server/src/server.ts`, `server/src/tests/seed.ts`.
- **Context & Why:** The database seed script executes on backend startup to ensure default media types (book, movie, tv, game, music, anime, manga, boardgame) and system users are populated. When scaling to multiple backend replicas (e.g., in container orchestration), both instances may invoke the seed concurrently. The seeding logic is idempotent and tolerates unique constraint collisions on initialization.

---

## 13. Shared Search Architecture

- **Code:**
  - `client/src/components/search/SearchPageShell.tsx`
  - `client/src/components/search/SearchHeader.tsx`
  - `client/src/components/search/SearchResults.tsx`
  - `client/src/components/search/ProviderAttribution.tsx`
  - `client/src/hooks/useProviderSearch.ts`
  - `client/src/hooks/useSearchLogging.tsx`
  - `client/src/hooks/useHideLogged.ts`
- **Context & Why:** Search interfaces for movies, TV shows, video games, board games, and music follow a unified structural pattern. This shared hierarchy separates layout, debounced input query handling, grid virtualization, "Hide logged" state management, and logging modals. Maintaining this standard avoids UI divergence and duplicate logic across search sections.

---

## 14. Data-Driven API Keys Form

- **Code:** `client/src/forms/ApiKeysForm.tsx`.
- **Context & Why:** The API key management view in the user settings UI is driven by a provider specification schema rather than hardcoded inputs. Each provider item specifies its service identifier, user-friendly label, link to obtain a free key, and validation hint. Adding new external providers only requires adding an entry to this configuration table.

---

## 15. No-AI-on-Provider-Data Rule

- **Reference:** [client/public/docs/providers.html](../client/public/docs/providers.html), `server/src/services/search/`.
- **Context & Why:** Terms of Service across third-party media data providers (TMDB, RAWG, Last.fm, MusicBrainz, BoardGameGeek, Open Library) strictly prohibit using their data to train, fine-tune, or feed generative AI models without prior contractual agreements. The application strictly forbids sending provider metadata or cached records to LLMs or generative services.

---

## 16. Goodreads Books Store Open Library Data, Synced in the Background

- **Code:** `server/src/services/imports/goodreadsImportService.ts`, `server/src/services/openLibrarySyncService.ts`, `server/src/queue/handlers/openLibrarySync.ts`.
- **Context & Why:** Goodreads CSV exports do not contain book genres or rich metadata. Previously, inline Open Library enrichment was attempted per-row during CSV import, which slowed down imports and performed unbatched single-item searches. Furthermore, Open Library's API terms request that clients avoid hundreds of individual requests and instead batch queries through `search.json` (e.g. `q=isbn:(A OR B OR ...)`). Following the music pattern, Goodreads imports store only Goodreads identity (title, author, year, Goodreads external ID and URL) instantly without network calls. A background rate-limited job (`openlibrary.sync`) then fills in canonical Open Library data (cover, genres, publisher, page count, work key) in efficient ISBN batches and title/author fallbacks. Stored Goodreads source and link are preserved for de-duplication and linking.

---

## 17. Dynamic Provider Links (Built from IDs, Not Stored)

- **Code:** `client/src/lib/providers.ts`, `client/src/lib/providerLinks.ts`, `server/src/api/domain/media.ts`.
- **Context & Why:** Outbound links to external provider web pages (TMDB, RAWG, Open Library, MusicBrainz, Last.fm, BoardGameGeek, AniList, Goodreads) are dynamically synthesized on the client from provider IDs (e.g. `sourceId`, `metadata.imdbId`, `metadata.workKey`, `metadata.releaseGroupId`, etc.). New media records do not persist `metadata.url` in the database. Building links from IDs guarantees that URL scheme changes or domain migrations don't require database migrations, and removes redundant URL data from stored metadata. Older records with stored URLs continue to use them as a fallback if IDs are missing.

---

## 18. Media Identity: `provider`/`providerId` and External-ID-Only Lookups

- **Code:** `server/src/prisma/schema.prisma`, `server/src/repositories/mediaRepository.ts`, `server/src/services/mediaService.ts`, `server/src/schemas/mediaSchemas.ts`.
- **Context & Why:** Previously, `Media` used ambiguous string columns `source` and `sourceId`. This allowed user-created custom media to mimic provider IDs or collide with external identities, and lookup routines used fallbacks that risked matching non-canonical or user-owned rows.
  To establish strict media identity:
  - `Media.source` and `Media.sourceId` were renamed to `Media.provider` and `Media.providerId`, typed to the `IdSource` enum (`tmdb`, `open_library`, `musicbrainz`, `lastfm`, `rawg`, `bgg`, `anilist`, `goodreads`, `mal`, `spotify`).
  - User-created custom media (`POST /media`, `PUT /media/:id`) strictly forbids setting `provider` or `providerId` (`400 "Custom media cannot specify a provider or providerId"`).
  - All shared media deduplication queries (`findMediaByProviderId`, `findMediaByExternalIds`) query `MediaExternalId` exclusively, with all direct table fallbacks removed.
  - External IDs attach strictly to system-owned media (`user.username === 'system'`).
  - A partial unique index `media_system_provider_providerId_key` enforces uniqueness of `(provider, provider_id)` across system media where neither is null.
  - Search results remain transient objects containing `source` and `sourceId`, while stored `Media` models expose `provider` and `providerId`.

---

## 19. Schema Cleanliness: Media Details, Subtype, Typed Timestamps & UserLogs Progress

- **Code:** `server/src/prisma/schema.prisma`, `server/src/schemas/detailsSchemas.ts`, `server/src/repositories/mediaRepository.ts`, `server/src/repositories/logsRepository.ts`, `client/src/lib/logDetails.ts`.
- **Context & Why:**
  - `Media.metadata` was an untyped catch-all JSON column holding disparate provider data, duplicate identity keys, and ad-hoc sync flags. It has been replaced by `Media.details Json?`, validated by strict per-subtype Zod schemas (`bookDetailsSchema`, `albumDetailsSchema`, `trackDetailsSchema`, `showDetailsSchema`, `seasonDetailsSchema`, `animeDetailsSchema`, `mangaDetailsSchema`, `movieDetailsSchema`, `gameDetailsSchema`, `boardgameDetailsSchema`, `customDetailsSchema`) using `.strict()` without unknown keys.
  - `Media.kind` (string) was replaced with `Media.subtype MediaSubtype?` (`enum MediaSubtype { album, track, show, season }`).
  - Provider timestamps (`fetchedAt`, `refreshCheckedAt`, `olSyncedAt`, `mbSyncedAt`, `coverResolvedAt`) were replaced by typed top-level columns on `Media`: `syncedAt DateTime?`, `syncCheckedAt DateTime?`, `purgedAt DateTime?`, alongside `releaseDate DateTime? @db.Date`.
  - `UserLogs.progress` JSON was replaced by typed columns: `progressEpisodes Int?`, `progressChapters Int?`, `progressVolumes Int?`.
  - `UserLogs.status` was converted to enum `LogStatus { wishlist, completed, in_progress, dropped }`.

---

## 20. Auth and Keys: Hashed Refresh Tokens & API Key Service Enum

- **Code:** `server/src/prisma/schema.prisma`, `server/src/repositories/authRepository.ts`, `server/src/repositories/apiKeyRepository.ts`, `server/src/schemas/apiKeySchemas.ts`, `server/src/providers/registry.ts`.
- **Context & Why:**
  - **Hashed Refresh Tokens:** Refresh tokens were previously stored in plain text in the `RefreshToken.token` column. If the database were compromised, valid refresh tokens could be directly stolen to hijack active sessions. Under task 51c, `RefreshToken.token` is replaced by `RefreshToken.tokenHash` (`sha256(token)` stored as hex). The raw token is sent to the client via HttpOnly cookie and verified/stored exclusively by its hash using a central helper (`hashRefreshToken`).
  - **One-time Sign-in:** The migration truncates the `RefreshToken` table cleanly rather than attempting to hash existing tokens. Consequently, **everyone signs in once more after upgrading**.
  - **ApiKeyService Enum:** The `UserAPIKey.service` column was previously an unconstrained string, and its schema validation improperly used `toIdSource`, which allowed adding API keys for non-key services (such as `goodreads`). It is now strictly typed as `ApiKeyService` (`lastfm`, `tmdb`, `rawg`, `bgg`). Unknown or unkeyed services are rejected with `400`. Keyed providers in `server/src/providers/registry.ts` are typed to `ApiKeyService | null` to guarantee compile-time alignment.

---

## 21. Log Entries, Editions, and Single-Item Relationships

- **Code:** `server/src/prisma/schema.prisma`, `server/src/services/logEntries.ts`, `server/src/services/mediaMergeService.ts`, `server/src/services/imports/entryPlan.ts`, `client/src/lib/logEntries.ts`.
- **Context & Why:**
  - **Entries, Not Multiple Logs:** A user maintains exactly one log per media item (`@@unique([userId, mediaId])`). Multiple dated experiences (re-reads, rewatches, replays) are recorded as `LogEntry` records attached to that log. This prevents "edition vs diary" ambiguity: tags, collections, status, and the user's overall rating stay neatly anchored to the item itself, while dates, progress, short entry notes, and edition details (title, format, language) attach to individual entries.
  - **An Item is Whatever the Provider Counts as One:** MediaTracker never splits or joins items beyond external provider definitions. The sole exception is Goodreads editions, which join on their matched Open Library work (`openLibraryWorkKey`) because Open Library is the stored provider. During Open Library sync and Goodreads refresh, duplicate items merge via `mergeMediaInto`, preserving all log entries, unioning tags, repacking collection item positions, keeping review notes, and preserving each entry's `edition.title`.
  - **One Rating Per Item:** A user gives one evaluation for the item as a whole, stored in `UserLogs.rating`. Entries do not duplicate or fragment ratings.
  - **Read Counts Without Dates Ignored:** Goodreads CSV exports contain `Read Count`, and MyAnimeList XML exports contain `my_times_watched` / `my_times_read`. However, neither provider exports dates for earlier sessions. Fabricating undated dummy entries would corrupt user reading diaries; consequently, re-read counts without dates are omitted.

---

## 22. Entry Names, One Journal Dialog and One Atomic Save

- **Code:** `server/src/prisma/migrations/20261120180000_entry_names`, `server/src/services/logService.ts`, `server/src/schemas/logSchemas.ts`, `client/src/components/logs/LogJournalDialog.tsx`, `client/src/lib/journalDraft.ts`.
- **Context & Why:**
  - **Entries are named, logs are not:** the "name" the user wanted belongs to each read, watch or play, not to the log. `LogEntry.name` replaces `edition.title` and `UserLogs.title` (and the server `displayTitle`). Logs always show the item's title. The migration moves edition titles to the entry name and a log's old title to its newest unnamed entry (dropped when the log has no entries).
  - **One Save for everything:** the old dialog saved the log with its Save and each entry with its own button, so a filled-in entry was dropped silently. The journal dialog stages the log fields and every entry change (add, edit, delete) and commits them with one `PUT /logs/:id` carrying an `entries` object, applied in a single transaction. When `entries` is present the server runs no automatic status entries, because the dialog has already applied those rules visibly.
  - **Dialog layout follows mockup D:** no header band; the rating is the number; tags under status; entries separated by `· · ·`.

---

## 23. Sealed Letters ("Letters to Later")

- **Code:** `server/src/services/letterState.ts`, `server/src/services/letterService.ts`, `server/src/repositories/letterRepository.ts`, `server/src/schemas/letterSchemas.ts`, `client/src/components/letters/`.
- **Context & Why:**
  - **The server withholds the text:** a seal the client enforces is only a hidden element; the words would sit in the network tab and the query cache. `body` leaves the server only through `POST /letters/:id/open` on a ready letter, and afterwards. The export follows the same rule, so it can't be used to unseal. This is not encryption: whoever runs the database can read it.
  - **No editing:** a letter you can rewrite isn't from the past. You can only tear it up.
  - **Ready is computed, never stored:** `letterState` is the one rule. No job has to flip a flag, and a date letter is ready the moment its date passes (`opensAt` is stored at noon UTC of the chosen day, like other calendar dates).
  - **"When I log this again":** an entry counts only if it was *created* after the letter, whatever dates it carries. Entries that already existed never open it. Adding an entry any way (journal, status change, import) counts.
  - **No notifications:** the app only says so when you're in it: the chip on the log, the badge on "Letters", the dude holding an envelope, and a prompt right after you log the item again.

---

## 24. Bulk Provider Refresh (`media.bulkRefresh`)

- **Code:** `server/src/services/mediaRefreshService.ts`, `server/src/queue/handlers/bulkRefresh.ts`, `server/src/api/controllers/mediaController.ts`, `client/src/features/settings/BulkRefreshCard.tsx`, `client/src/features/settings/useBackgroundJob.ts`.
- **Context & Why:**
  - **One canonical refresh path:** `bulkRefreshMedia` calls `refreshMedia` for each provider-backed item logged by the user, ordered stalest first (`syncedAt asc nulls first`). Provider enrichment rules, Steam to RAWG mapping, and Goodreads to Open Library merges stay in one place.
  - **One job per user:** `POST /media/refresh` rejects a second concurrent run with `409 { jobId }` regardless of media type. The client catches `JobAlreadyRunningError` and attaches the progress bar to the active job.
  - **Fast skips before network calls:** The loop loads the user's configured API key services once, skips custom media (`provider === null`), skips items whose required key is missing (including `rawg` for Steam games), and skips items synced within 10 minutes unless `force` is `true`.
  - **Rate-limit alignment:** `providerFetch` caps `Retry-After` pauses at 65 seconds so 60-second provider windows (such as AniList) complete cleanly. The global Express limiter allows 100 requests per minute, and `useBackgroundJob` polls every 3 seconds.

---

## 25. Shareable PNG Exports and Cover Image Proxy

- **Code:** `server/src/services/imageProxyService.ts`, `client/src/lib/exportCanvas.ts`, `client/src/lib/recapExport.ts`, `client/src/lib/collectionExport.ts`, `client/src/features/stats/StatsRecapDialog.tsx`, `client/src/features/collections/CollectionPosterDialog.tsx`.
- **Context & Why:**
  - **Direct Canvas 2D instead of DOM capture:** Libraries that capture DOM nodes fail on Tailwind v4 `oklch` colors, Safari `<foreignObject>` restrictions, and font races. Drawing directly onto `<canvas>` adds zero dependencies, keeps both themes exact to `client/DESIGN.md`, and makes the modal preview identical to the downloaded PNG.
  - **Direct CORS first, authenticated proxy second:** `loadProxiedImage` tries `crossOrigin="anonymous"` first so CORS-enabled CDNs (Cover Art Archive, TMDB, AniList, Open Library) use the browser cache and avoid server load. CDNs without CORS headers fall back to `GET /media/image-proxy` with concurrency capped at 4.
  - **Proxy SSRF protection:** `imageProxyService` enforces an HTTPS host allowlist, resolves DNS to block private or loopback IPv4 and IPv6 addresses on every hop, re-validates up to 3 redirects, blocks SVG, caps responses at 5 MB, and paces upstream requests through provider rate limiters.
  - **Summary versus per-type recaps:** All-Media Summary cards omit cross-type creators and focus on cross-media totals, media breakdown by name, average pace, and completion rate. Per-Type cards add type-specific ledgers, top 3 creators, top 3 categories, optional top 3 tags, and an Albums/Tracks filter for music.

---

## 26. Display-Only "Hide Categories" Preference

- **Code:** `server/src/schemas/userSchemas.ts`, `client/src/features/settings/UserSettingsForm.tsx`, `client/src/features/logs/LogRow.tsx`, `client/src/features/logs/LogTile.tsx`, `client/src/features/media/MediaRow.tsx`.
- **Context & Why:**
  - **Reduce card noise without losing metadata:** Provider genres are sometimes noisy on dense lists. Storing `hideCategories` in `User.preferences` syncs the toggle across devices and hides category chips on cards while leaving personal user tags visible and keeping category filters active.


