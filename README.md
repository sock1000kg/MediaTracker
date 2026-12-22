# MediaTracker

[![CI](https://github.com/sock1000kg/MediaTracker/actions/workflows/ci.yml/badge.svg)](https://github.com/sock1000kg/MediaTracker/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A self-hostable media journal: books, music, anime, manga, movies, TV, video games and board games, all in one place. Search a catalogue, log it, rate it and keep notes, or add your own media. Designed to be simple, and feels more like a journal rather than a media bank. Created for my personal use, so intergration and settings are limited to my current needs at the moment.

**Live demo:** <https://media-tracker.sock1000kg.io.vn/> (username `demo`, password `Demo123!!!`; the demo account is reset weekly)

## Features

- **One log for everything:** status, a 0–100 rating, notes, and dated journal entries (for re-reads, re-watches, editions, and progress) for any media type, including your own custom types. Completing a TV show or music album can automatically log its seasons or tracks.
- **Search built in:**
  - Books ([Open Library](https://openlibrary.org)), with author, subject, language, year and sort filters
  - Music ([MusicBrainz](https://musicbrainz.org/doc/MusicBrainz_API)): albums and tracks, with MusicBrainz genres saved as categories and covers from the Cover Art Archive
  - Anime and manga ([AniList](https://anilist.co))
  - Movies and TV ([TMDB](https://www.themoviedb.org/documentation/api)), with expandable seasons
  - Games ([RAWG](https://rawg.io/apidocs)): video games and board games ([BoardGameGeek](https://boardgamegeek.com))
- **Stats:** activity over time, ratings, top categories, top tags and creators, interactive cover pile, and type-specific stats (including movie & TV hours watched).
- **Personal tags:** private tags per user with autocomplete, set semantics on logs, and management in Settings.
- **Collections:** private collections (ordered lists) with optional ranking.
- **Sealed letters:** time-locked or re-log-triggered notes attached to any log, kept sealed until their unlock condition is met.
- **Imports**:
  - **Goodreads:** upload your Goodreads CSV export
  - **MyAnimeList:** upload your MAL anime or manga export (`.xml` or `.xml.gz`)
  - **AniList:** import public anime and manga lists by username (deduplicates against MAL)
  - **Steam:** import your Steam library and playtime by SteamID64, profile URL, or vanity name (with optional RAWG metadata enrichment)
  - **Letterboxd:** upload your Letterboxd ZIP export (ratings, diary, watchlist, likes, and lists as collections)
- **Browsing:**
  - list or cover-grid views with cover-overlay quick actions
  - grouping by month or type, with Load more / Load all per group
  - URL-synced tabs, filters (type, status, category, tag, source, rating), search queries, and collections
  - multi-key sorting
- **Settings:** profile and password, preferences synced across devices, JSON/CSV export, account deletion.
- **Security:** short-lived JWT access tokens plus rotating HttpOnly refresh cookies, Zod validation, Helmet, rate limiting, gzip compression, and encrypted per-user API keys.

## Tech stack

| Area            | Tools                                                                          |
| --------------- | ------------------------------------------------------------------------------ |
| Frontend        | React 19, Vite, TypeScript, Tailwind CSS v4, shadcn/ui (Radix), TanStack Query |
| Backend         | Node.js 22, Express 5, TypeScript, Prisma, PostgreSQL 17, Zod                  |
| Background jobs | BullMQ on [Valkey](https://valkey.io) (BSD-licensed, Redis-compatible)         |
| Testing         | Jest, Vitest, Supertest                                                        |
| Ops             | Docker, Docker Compose, GitHub Actions                                         |

## Quick start

You need **Docker** with Docker Compose, plus **Node.js 22** if you want to run scripts outside containers.

```bash
git clone https://github.com/sock1000kg/MediaTracker.git
cd MediaTracker
cp server/.env.example server/.env    # then fill in the values, see docs/configuration.md
docker compose --env-file server/.env -f docker-compose.yml -f docker-compose.dev.yml up --build
```

| Service                     | URL                                              |
| --------------------------- | ------------------------------------------------ |
| Frontend (Vite, hot reload) | <http://localhost:5173>                          |
| API                         | <http://localhost:5000> (health: `GET /healthz`) |
| Prisma Studio               | <http://localhost:5555>                          |

On start, the backend runs the database migrations and seeds the system and demo users. Registering a new account needs the `REGISTER_KEY` from your `.env`.

Searching movies/TV, video games, and board games — and importing from Steam — needs your own free API keys or tokens: TMDB, RAWG, BoardGameGeek (application token from [boardgamegeek.com/applications](https://boardgamegeek.com/applications)), and Steam. These are per-user keys configured in the app under **Settings → API Keys**. Books, music, and anime/manga need no key.

See **[docs/setup.md](docs/setup.md)** for running tests, production builds and running without Docker.

## Documentation

| Doc                                            | Contents                                                               |
| ---------------------------------------------- | ---------------------------------------------------------------------- |
| [AGENTS.md](AGENTS.md)                         | Guide for coding agents                                                |
| [docs/decisions.md](docs/decisions.md)         | Architectural decisions, constraints, and provider quirks              |
| [docs/setup.md](docs/setup.md)                 | Local development, tests, production build                             |
| [docs/configuration.md](docs/configuration.md) | Every environment variable                                             |
| [docs/api.md](docs/api.md)                     | REST API reference                                                     |
| [docs/architecture.md](docs/architecture.md)   | How the server, search providers, job queue and auth fit together      |
| [client/public/docs/providers.html](client/public/docs/providers.html) | Data providers: their terms, what we must not do, required attribution (served at /docs/providers.html) |
| [docs/deployment.md](docs/deployment.md)       | Docker images, Compose files, CI/CD                                    |
| [client/DESIGN.md](client/DESIGN.md)           | Visual design system and UI behaviour                                  |

## Project structure

```
.
├── client/               React app (Vite)
│   ├── src/api/          API client (auth refresh, typed endpoints)
│   ├── src/features/     Feature modules (logs, media, collections, stats, search, settings, letters)
│   ├── src/components/   Shared UI primitives (ui, layout, media-view, dialogs, tags)
│   ├── src/pages/        Route shells (Homepage, Landing, auth)
│   └── DESIGN.md         Design system
├── server/               Express API
│   ├── src/api/          Routes and controllers
│   ├── src/services/     Business logic and search providers
│   ├── src/repositories/ Prisma data access
│   ├── src/queue/        Job queue (BullMQ/Valkey and in-memory drivers)
│   ├── src/prisma/       Schema and migrations
│   └── src/tests/        Unit and integration tests
├── docs/                 Documentation
└── docker-compose*.yml   Base, dev, prod-like and test stacks
```

## Roadmap

- Pagination and server-side caching for large libraries and external providers
- Optional sync with external scrobble/tracking databases (e.g. ListenBrainz)
- Cross-media recommendations

## Acknowledgements

Search and import data comes from Open Library, AniList, RAWG, Steam, TMDB, BoardGameGeek, and MusicBrainz / Cover Art Archive. This product uses the TMDB API but is not endorsed or certified by TMDB.

## License

[MIT](LICENSE) © sock1000kg
