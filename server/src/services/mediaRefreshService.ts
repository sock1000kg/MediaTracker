import prisma from "@/prismaClient.js"
import { AppError } from "@/api/domain/error.js"
import { MEDIA_INCLUDE, formatMedia } from "@/repositories/mediaFormat.js"
import { getStorageProviderForSource, PROVIDER_REGISTRY, ProviderName } from "@/providers/registry.js"
import { getAllApiKeys } from "@/repositories/apiKeyRepository.js"
import { applySearchResultToMedia } from "@/services/applySearchResult.js"
import { promoteGoodreadsToOpenLibrary } from "@/services/openLibrarySyncService.js"
import { SearchResult } from "@/schemas/search/searchSchemas.js"

// TMDB
import { tmdbSearchService } from "@/services/search/tmdbSearchService.js"
import { refreshSingleTmdbItem } from "@/services/tmdbRefreshService.js"

// RAWG
import { rawgSearchService } from "@/services/search/rawgSearchService.js"
import { pickRawgMatch } from "@/services/imports/steamImportService.js"

// AniList
import { anilistSearchService } from "@/services/search/anilistSearchService.js"

// Open Library
import { openLibraryService } from "@/services/search/openLibrarySearchService.js"
import type { OpenLibraryBook } from "@/schemas/search/bookSchemas.js"

// BGG
import { bggSearchService } from "@/services/search/bggSearchService.js"

// MusicBrainz
import {
    musicBrainzClient,
    extractReleaseGroupGenres,
    creditName,
    MbReleaseGroupDetail,
} from "@/services/search/musicBrainzClient.js"
import { pickTrackReleaseGroup } from "@/services/search/musicBrainzSearchService.js"

const TEN_MINUTES_MS = 10 * 60 * 1000
const BULK_REFRESH_ERROR_CAP = 20
// A search by artist + title found nothing: unlike a stored id that went missing, the provider never had it
const NO_MUSICBRAINZ_MATCH = "MusicBrainz has no match for this"

export interface BulkRefreshErrorItem {
    mediaId: string
    title: string
    reason: string
}

export interface BulkRefreshResult {
    total: number
    refreshed: number
    skipped: number
    failed: number
    errors: BulkRefreshErrorItem[]
    errorsTruncated: number
}

type RefreshableMedia = NonNullable<Awaited<ReturnType<typeof prisma.media.findUnique<{
    where: { id: string },
    include: {
        parent: true,
        children: { select: { id: true } },
        mediaType: true,
        genres: { include: { genre: true } },
        creators: { include: { creator: true } },
        externalIds: true,
    },
}>>>>

function parseRawgGameId(id?: string | null): number | null {
    const match = /^game-(\d+)$/.exec(id ?? "") || /^(\d+)$/.exec(id ?? "")
    return match ? Number(match[1]) : null
}

type Refresher = (userId: string, media: RefreshableMedia, details: Record<string, unknown>) => Promise<void | { mergedInto: string }>

export class MediaRefreshService {
    private readonly refreshers: Partial<Record<ProviderName, Refresher>> = {
        tmdb: this.refreshTmdb,
        rawg: this.refreshRawg,
        steam: this.refreshSteam,
        anilist: this.refreshAniList,
        openlibrary: (userId, media, details) =>
            media.provider === "goodreads"
                ? this.refreshGoodreads(userId, media, details)
                : this.refreshOpenLibrary(userId, media, details),
        bgg: this.refreshBgg,
        musicbrainz: this.refreshMusic,
    }

    async refreshMedia(userId: string, mediaId: string, opts?: { bypassCooldown?: boolean }) {
        const media = await prisma.media.findUnique({
            where: { id: mediaId },
            include: {
                parent: true,
                children: { select: { id: true } },
                mediaType: true,
                genres: { include: { genre: true } },
                creators: { include: { creator: true } },
                externalIds: true,
            },
        })

        if (!media) {
            throw new AppError("Media not found", 404)
        }

        // Custom media (no provider): 400 "Nothing to refresh"
        if (!media.provider) {
            throw new AppError("Nothing to refresh", 400)
        }

        // Permission: Allowed when the user has a log of that media (or of its parent/child)
        const allowedMediaIds = [media.id]
        if (media.parentId) allowedMediaIds.push(media.parentId)
        if (media.children?.length) {
            allowedMediaIds.push(...media.children.map(c => c.id))
        }

        const userLog = await prisma.userLogs.findFirst({
            where: {
                userId,
                mediaId: { in: allowedMediaIds },
            },
        })

        if (!userLog) {
            throw new AppError("You can only refresh media you have logged", 403)
        }

        // Rate limit: 10-minute limit reads syncedAt column
        if (!opts?.bypassCooldown && media.syncedAt) {
            const lastTime = media.syncedAt.getTime()
            const elapsed = Date.now() - lastTime
            if (elapsed < TEN_MINUTES_MS) {
                const remainingMinutes = Math.ceil((TEN_MINUTES_MS - elapsed) / 60000)
                throw new AppError(
                    `This item was refreshed recently. Please wait ${remainingMinutes} minute${remainingMinutes > 1 ? "s" : ""} before refreshing again.`,
                    429
                )
            }
        }

        const details = (media.details ?? {}) as Record<string, unknown>

        // Import sources (letterboxd, mal, goodreads) refresh through the provider they convert to
        const storageProvider = getStorageProviderForSource(media.provider)
        const refresher = storageProvider ? this.refreshers[storageProvider] : undefined
        if (!refresher) {
            throw new AppError("Nothing to refresh", 400)
        }
        const outcome = await refresher.call(this, userId, media, details)

        // The row turned out to be another edition of a book we already hold: it merged into that one
        const survivorId = outcome ? outcome.mergedInto : media.id
        const updated = await prisma.media.findUniqueOrThrow({
            where: { id: survivorId },
            include: MEDIA_INCLUDE,
        })

        return outcome ? { ...formatMedia(updated), mergedInto: outcome.mergedInto } : formatMedia(updated)
    }

    async bulkRefreshMedia(
        userId: string,
        opts: { mediaType?: string; force?: boolean },
        onProgress?: (pct: number) => Promise<void> | void
    ): Promise<BulkRefreshResult> {
        const items = await prisma.media.findMany({
            where: {
                provider: { not: null },
                logs: { some: { userId } },
                ...(opts.mediaType ? { mediaType: { name: opts.mediaType } } : {}),
            },
            select: { id: true, title: true, provider: true, syncedAt: true },
            orderBy: { syncedAt: { sort: "asc", nulls: "first" } },
        })

        if (items.length === 0) {
            await onProgress?.(100)
            return {
                total: 0,
                refreshed: 0,
                skipped: 0,
                failed: 0,
                errors: [],
                errorsTruncated: 0,
            }
        }

        const userKeys = await getAllApiKeys(userId)
        const configuredKeys = new Set<string>(userKeys.map((k) => k.service))

        let refreshed = 0
        let skipped = 0
        let failed = 0
        const errors: BulkRefreshErrorItem[] = []
        let errorsTruncated = 0

        for (let i = 0; i < items.length; i++) {
            const item = items[i]

            try {
                const storageProvider = getStorageProviderForSource(item.provider)
                if (!storageProvider || !this.refreshers[storageProvider]) {
                    skipped++
                    continue
                }

                const requiredKey = storageProvider === "steam"
                    ? "rawg"
                    : PROVIDER_REGISTRY[storageProvider]?.keyService
                if (requiredKey && !configuredKeys.has(requiredKey)) {
                    skipped++
                    continue
                }

                if (!opts.force && item.syncedAt && Date.now() - item.syncedAt.getTime() < TEN_MINUTES_MS) {
                    skipped++
                    continue
                }

                await this.refreshMedia(userId, item.id, { bypassCooldown: Boolean(opts.force) })
                refreshed++
            } catch (err) {
                if (
                    err instanceof AppError &&
                    (err.status === 429 ||
                        (err.status === 400 && err.message === "Nothing to refresh") ||
                        (err.status === 404 && err.message === "Media not found"))
                ) {
                    skipped++
                } else {
                    failed++
                    if (errors.length < BULK_REFRESH_ERROR_CAP) {
                        const reason = err instanceof Error ? err.message : "Refresh failed"
                        errors.push({ mediaId: item.id, title: item.title, reason })
                    } else {
                        errorsTruncated++
                    }
                }
            } finally {
                await onProgress?.(Math.round(((i + 1) / items.length) * 100))
            }
        }

        return {
            total: items.length,
            refreshed,
            skipped,
            failed,
            errors,
            errorsTruncated,
        }
    }

    private async refreshTmdb(userId: string, media: RefreshableMedia, _details: Record<string, unknown>) {
        if (media.provider === "letterboxd") {
            const match = await tmdbSearchService.findMovie(media.title, media.year, { userId })
            if (!match) {
                throw new AppError("The provider no longer has this item", 404)
            }
            const tmdbExt = [{ provider: "tmdb", externalId: match.sourceId }]
            await applySearchResultToMedia(media, match, {
                mediaTypeName: "movie",
                data: { provider: "tmdb", providerId: match.sourceId },
                externalIds: [
                    ...(media.providerId ? [{ provider: "letterboxd", externalId: media.providerId }] : []),
                    ...tmdbExt,
                    ...(match.externalIds ?? []).filter(e => e.provider === "tmdb").map(e => ({ provider: "tmdb", externalId: e.id })),
                ],
            })
            return
        }

        const userApiKey = await tmdbSearchService.getUserApiKey(userId)
        await refreshSingleTmdbItem(media, userApiKey, prisma)
    }

    private async applyRawgGame(
        userId: string,
        media: RefreshableMedia,
        gameId: number,
        recordRawgExternalId = false
    ) {
        const game = await rawgSearchService.getGame(gameId, { userId })
        await applySearchResultToMedia(media, game, {
            mediaTypeName: "game",
            keepDetails: ["score", "scoreScale", "metacritic", "avgPlaytimeHours", "publishers", "platforms"],
            replaceAlternates: true,
            externalIds: recordRawgExternalId && game.sourceId
                ? [{ provider: "rawg", externalId: game.sourceId }]
                : undefined,
        })
    }

    private async refreshRawg(userId: string, media: RefreshableMedia, _details: Record<string, unknown>) {
        const gameId = parseRawgGameId(media.providerId)
        if (!gameId) throw new AppError("The provider no longer has this item", 404)
        await this.applyRawgGame(userId, media, gameId)
    }

    private async refreshSteam(userId: string, media: RefreshableMedia, _details: Record<string, unknown>) {
        const rawgExt = media.externalIds?.find(e => e.provider === "rawg")
        let gameId = parseRawgGameId(rawgExt?.externalId)

        if (!gameId) {
            const { results } = await rawgSearchService.searchGamesRawg(userId, media.title, 1)
            const match = pickRawgMatch(media.title, results)
            gameId = parseRawgGameId(match?.sourceId)
            if (!gameId) {
                throw new AppError("Couldn't find a matching game on RAWG", 404)
            }
        }

        await this.applyRawgGame(userId, media, gameId, true)
    }

    private async refreshAniList(_userId: string, media: RefreshableMedia, details: Record<string, unknown>) {
        const kind = (media.mediaType?.name === "manga" ? "manga" : "anime")

        if (media.provider === "mal") {
            const rawMalId = typeof details?.idMal === "number" ? details.idMal : Number(media.providerId)
            if (!rawMalId || Number.isNaN(rawMalId)) {
                throw new AppError("The provider no longer has this item", 404)
            }
            const matches = await anilistSearchService.getByMalIds([rawMalId], kind)
            const match = matches.get(rawMalId)
            if (!match) {
                throw new AppError("The provider no longer has this item", 404)
            }
            const anilistId = /^(?:anime|manga)-(\d+)$/.exec(match.sourceId ?? "")?.[1]
            await applySearchResultToMedia(media, match, {
                mediaTypeName: kind,
                replaceAlternates: true,
                data: { provider: "anilist", providerId: match.sourceId },
                externalIds: [
                    ...(media.providerId ? [{ provider: "mal", externalId: media.providerId }] : []),
                    ...(match.sourceId ? [{ provider: "anilist", externalId: match.sourceId }] : []),
                    ...(anilistId ? [{ provider: "anilist", externalId: anilistId }] : []),
                ],
            })
            return
        }

        let anilistId: number | null = null
        const match = /^(?:anime|manga)-(\d+)$/.exec(media.providerId ?? "") || /^(\d+)$/.exec(media.providerId ?? "")
        if (match) {
            anilistId = Number(match[1])
        } else {
            const ext = media.externalIds?.find(e => e.provider === "anilist" || e.provider === "mal")
            if (ext) anilistId = Number(ext.externalId)
        }
        if (!anilistId) throw new AppError("The provider no longer has this item", 404)

        const mapped = await anilistSearchService.getById(anilistId, kind)
        await applySearchResultToMedia(media, mapped, {
            mediaTypeName: kind,
            replaceAlternates: true,
            externalIds: (mapped.externalIds ?? []).map(e => ({ provider: e.provider, externalId: e.id })),
        })
    }

    private async refreshOpenLibrary(_userId: string, media: RefreshableMedia, _details: Record<string, unknown>) {
        const sourceId = media.providerId
        if (!sourceId) throw new AppError("The provider no longer has this item", 404)

        const book = await openLibraryService.findDocByWorkKey(sourceId)
        if (!book) {
            throw new AppError("The provider no longer has this item", 404)
        }
        await applySearchResultToMedia(media, openLibraryService.mapResults([book])[0], { mediaTypeName: "book" })
    }

    private async refreshGoodreads(_userId: string, media: RefreshableMedia, _details: Record<string, unknown>) {
        const olWorkKey = media.externalIds?.find(e => e.provider === "openlibrary")?.externalId

        const cleanIsbn = media.externalIds?.find(e => e.provider === "isbn13" || e.provider === "isbn")?.externalId

        let doc: OpenLibraryBook | null = null

        const DOC_FIELDS = "key,isbn,title,author_name,cover_i,number_of_pages_median,publisher,subject,first_publish_year,editions,editions.title,editions.language"

        if (olWorkKey) {
            doc = await openLibraryService.findDocByWorkKey(olWorkKey, DOC_FIELDS)
        }

        if (!doc && cleanIsbn) {
            doc = await openLibraryService.findDocByIsbn(cleanIsbn, DOC_FIELDS)
        }

        if (!doc) {
            try {
                doc = await openLibraryService.findByTitleAuthor(media.title, media.creator)
            } catch (err) {
                if (err instanceof AppError) throw err
                throw new AppError("Provider is unavailable", 503)
            }
        }

        if (!doc) {
            throw new AppError("The provider no longer has this item", 404)
        }

        const res = await promoteGoodreadsToOpenLibrary(media, doc, { db: prisma, onMergeError: "throw" })
        if (res.outcome === "merged") return { mergedInto: res.mergedInto }
    }

    private async refreshBgg(userId: string, media: RefreshableMedia, _details: Record<string, unknown>) {
        const thingId = Number(media.providerId)
        if (!media.providerId || !Number.isInteger(thingId)) {
            throw new AppError("The provider no longer has this item", 404)
        }
        const thing = await bggSearchService.getThing(thingId, { userId })
        await applySearchResultToMedia(media, thing, { mediaTypeName: "boardgame", replaceAlternates: true })
    }

    private async refreshMusic(_userId: string, media: RefreshableMedia, _details: Record<string, unknown>) {
        const isTrack = media.subtype === "track"
        const now = new Date()

        if (isTrack) {
            let rec: Awaited<ReturnType<typeof musicBrainzClient.getRecording>>
            try {
                rec = await musicBrainzClient.getRecording(media.providerId ?? "")
            } catch {
                throw new AppError("Provider is unavailable", 503)
            }
            if (!rec) {
                throw new AppError("The provider no longer has this item", 404)
            }

            const rg = pickTrackReleaseGroup(rec.releases)

            let parentId = media.parentId
            if (!parentId && rg) {
                const albumExt = await prisma.mediaExternalId.findFirst({
                    where: {
                        provider: "musicbrainz",
                        externalId: rg.id,
                    },
                    select: { mediaId: true },
                })
                parentId = albumExt?.mediaId ?? null
            }

            const creditedName = creditName(rec["artist-credit"])
            const durationSec = rec.length ? Math.round(rec.length / 1000) : null
            const result: SearchResult = {
                mediaType: "music",
                subtype: "track",
                source: "musicbrainz",
                sourceId: media.providerId ?? "",
                title: rec.title || media.title,
                originalTitle: null,
                creator: creditedName || media.creator,
                creators: creditedName ? [{ name: creditedName, role: "artist" }] : undefined,
                year: null,
                description: media.description,
                imageUrl: rg ? musicBrainzClient.getCoverArtUrl(rg.id) : media.imageUrl,
                genres: [],
                details: durationSec != null ? { durationSec } : {},
            }
            await applySearchResultToMedia(media, result, {
                mediaTypeName: "music",
                subtype: "track",
                keepDetails: ["durationSec"],
                replaceGenres: true,
                data: {
                    parentId,
                    provider: "musicbrainz",
                    providerId: media.providerId,
                    subtype: "track",
                },
                externalIds: [{ provider: "musicbrainz", externalId: media.providerId ?? "" }],
                now,
            })
        } else {
            // Album (M1)
            const mbReleaseGroupId = media.provider === "musicbrainz"
                ? media.providerId
                : media.externalIds?.find(e => e.provider === "musicbrainz")?.externalId

            if (!mbReleaseGroupId) {
                throw new AppError(NO_MUSICBRAINZ_MATCH, 404)
            }

            let rg: MbReleaseGroupDetail | null = null
            try {
                rg = await musicBrainzClient.getReleaseGroup(mbReleaseGroupId)
            } catch {
                throw new AppError("Provider is unavailable", 503)
            }
            if (!rg) {
                throw new AppError("The provider no longer has this item", 404)
            }

            const artistCredit = creditName(rg["artist-credit"]) || media.creator
            let year = media.year
            const firstReleaseDate = rg["first-release-date"]
            if (firstReleaseDate) {
                const y = parseInt(firstReleaseDate.slice(0, 4), 10)
                if (!Number.isNaN(y)) year = y
            }
            const coverUrl = musicBrainzClient.getCoverArtUrl(mbReleaseGroupId) || media.imageUrl
            const mbGenres = extractReleaseGroupGenres(rg.genres)

            const result: SearchResult = {
                mediaType: "music",
                subtype: "album",
                source: "musicbrainz",
                sourceId: mbReleaseGroupId,
                title: rg.title || media.title,
                originalTitle: null,
                creator: artistCredit,
                creators: artistCredit ? [{ name: artistCredit, role: "artist" }] : undefined,
                year: year != null ? String(year) : null,
                releaseDate: firstReleaseDate ?? null,
                description: media.description,
                imageUrl: coverUrl,
                genres: mbGenres,
                details: {
                    format: rg["primary-type"] ?? undefined,
                    formatTags: rg["secondary-types"] ?? undefined,
                },
            }
            await applySearchResultToMedia(media, result, {
                mediaTypeName: "music",
                subtype: "album",
                replaceGenres: true,
                data: {
                    provider: "musicbrainz",
                    providerId: mbReleaseGroupId,
                    subtype: "album",
                },
                externalIds: [{ provider: "musicbrainz", externalId: mbReleaseGroupId }],
                now,
            })
        }
    }
}

export const mediaRefreshService = new MediaRefreshService()
