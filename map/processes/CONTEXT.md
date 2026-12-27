# Processes Catalog

End-to-end movements that actually run across backend and frontend.

- [auth-session.md](auth-session.md) — login, hashed refresh token rotation, logout, and `APP_DOMAIN` cookie scoping
- [log-journal-save.md](log-journal-save.md) — staged journal dialog → atomic `PUT /logs/:id` with entries & status rules
- [search-and-log.md](search-and-log.md) — provider search (URL-synced, abortable) → `PUT /media/media-log`
- [provider-import.md](provider-import.md) — file/API imports → BullMQ job → `batchWrite` dedupe → polling UI
- [provider-refresh.md](provider-refresh.md) — single & bulk provider refresh, Steam→RAWG, Goodreads→Open Library merge
- [png-export.md](png-export.md) — Stats Recap & Collection Poster Canvas 2D export + authenticated `GET /media/image-proxy`
- [recent-activity-inbox.md](recent-activity-inbox.md) — Home tab Recent Activity inbox (ListenBrainz, Steam, AniList) + 1-click log
