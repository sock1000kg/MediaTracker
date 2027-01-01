import {
    searchResultsSchema,
    searchResultSchema,
    type SearchResult,
    type createMediaAndLogSchema,
} from "@/schemas/search/searchSchemas.js"
import { validateSchema } from "@/utilities.js"
import { AppError } from "@/api/domain/error.js"
import {
    musicBrainzClient,
    creditName,
    MB_SEARCH_PAGE_SIZE,
    extractReleaseGroupGenres,
    type MusicBrainzRelease,
} from "./musicBrainzClient.js"
import prisma from "@/prismaClient.js"
import type { z } from "zod"

export function pickTrackReleaseGroup(
    releases?: Array<{
        status?: string | null
        "release-group"?: {
            id: string
            "primary-type"?: string | null
            "secondary-types"?: string[] | null
        } | null
    }>
) {
    const withRg = (releases ?? []).filter(
        (r): r is typeof r & { "release-group": NonNullable<typeof r["release-group"]> } =>
            Boolean(r["release-group"])
    )
    if (withRg.length === 0) return undefined

    const isPlainAlbum = (rg: NonNullable<typeof withRg[number]["release-group"]>) =>
        rg["primary-type"] === "Album" && (!rg["secondary-types"] || rg["secondary-types"].length === 0)

    const chosen =
        withRg.find(r => r.status === "Official" && isPlainAlbum(r["release-group"])) ??
        withRg.find(r => isPlainAlbum(r["release-group"])) ??
        withRg.find(r => r.status === "Official") ??
        withRg[0]

    return chosen?.["release-group"]
}

export function mapReleaseTracks(release: MusicBrainzRelease, artistFallback: string): SearchResult[] {
    const albumArtist = creditName(release["artist-credit"]) || artistFallback
    const albumYear = release.date && /^\d{4}/.test(release.date) ? release.date.slice(0, 4) : null
    const results: SearchResult[] = []

    const media = release.media ?? []
    let trackCounter = 1

    for (const medium of media) {
        const tracks = medium.tracks ?? []
        for (const t of tracks) {
            const trackNumber = t.position ?? trackCounter
            trackCounter++

            const trackArtist = creditName(t["artist-credit"]) || albumArtist
            const trackMbid = t.recording?.id || t.id
            const sourceId = trackMbid || `musicbrainz:${release.id}#${trackNumber}`
            const durationMs = t.length ?? t.recording?.length ?? null
            const durationSec = durationMs != null ? Math.round(durationMs / 1000) : null

            results.push({
                mediaType: "music",
                subtype: "track",
                title: t.title || t.recording?.title || "Unknown track",
                creator: trackArtist,
                creators: trackArtist ? [{ name: trackArtist, role: "artist" }] : undefined,
                year: albumYear,
                description: null,
                source: "musicbrainz",
                sourceId,
                imageUrl: null,
                details: {
                    ...(durationSec != null ? { durationSec } : {}),
                },
                ...(trackMbid ? { externalIds: [{ provider: "musicbrainz", id: trackMbid }] } : {}),
            })
        }
    }

    return results
}

type LogPayload = z.output<typeof createMediaAndLogSchema>
export type MusicMediaData = LogPayload["mediaData"]
export type MusicParent = LogPayload["parent"]

export interface MusicEnrichment {
    /** Set when a track's recording belongs to an album the user already has */
    parentMediaId: string | null
}

/**
 * Log-time enrichment for a MusicBrainz search result. An album is filled in from its release
 * group (title, artist credit, first release date, genres, format, Cover Art Archive cover). A
 * track is linked to its album when the user already has it. Other sources are left as they are.
 */
export async function enrichMusicOnLog(mediaData: MusicMediaData, parent: MusicParent): Promise<MusicEnrichment> {
    let parentMediaId: string | null = null
    if (mediaData.source !== "musicbrainz") return { parentMediaId }
    // Ids found while enriching ride along on mediaData; createImportedMedia reads them from there
    const mediaExtIds = mediaData as { externalIds?: { provider: string; externalId?: string; id?: string }[] }
    const detailsObj = { ...((mediaData.details ?? {}) as Record<string, unknown>) }
    const isTrack = mediaData.subtype === "track" || detailsObj.subtype === "track"

    if (isTrack) {
        let albumId = typeof detailsObj.mbReleaseGroupId === "string" && detailsObj.mbReleaseGroupId ? detailsObj.mbReleaseGroupId : null
        // The album's id only links the track: left in the details it would become the track's own external id
        delete detailsObj.mbReleaseGroupId

        if (!mediaData.imageUrl && parent) mediaData.imageUrl = parent.imageUrl ?? null

        const recordingId = mediaData.sourceId
        const needsRecordingLookup =
            Boolean(recordingId) &&
            !parent &&
            (!mediaData.imageUrl || detailsObj.durationSec == null || !albumId)

        if (needsRecordingLookup && recordingId) {
            try {
                const rec = await musicBrainzClient.getRecording(recordingId)
                if (rec) {
                    if (rec.title) mediaData.title = rec.title
                    const credited = creditName(rec["artist-credit"])
                    if (credited) {
                        mediaData.creator = credited
                        mediaData.creators = [{ name: credited, role: "artist" }]
                    }
                    if (rec.length && detailsObj.durationSec == null) {
                        detailsObj.durationSec = Math.round(rec.length / 1000)
                    }
                    const rg = pickTrackReleaseGroup(rec.releases)
                    if (rg) {
                        if (!albumId) albumId = rg.id
                        if (!mediaData.imageUrl) {
                            mediaData.imageUrl = musicBrainzClient.getCoverArtUrl(rg.id)
                        }
                    }
                }
            } catch (mbErr) {
                console.warn("MusicBrainz track lookup failed; logging the search result as it is:", mbErr)
            }
        }

        if (!parent && albumId) {
            const parentExt = await prisma.mediaExternalId.findFirst({
                where: { provider: "musicbrainz", externalId: albumId },
                include: { media: true },
            })
            if (parentExt?.media) parentMediaId = parentExt.media.id
        }
        const now = new Date()
        mediaData.subtype = "track"
        mediaData.syncedAt = now
        mediaData.syncCheckedAt = now
        if (!mediaData.imageUrl && parent) mediaData.imageUrl = parent.imageUrl ?? null
        mediaData.details = (Object.keys(detailsObj).length > 0 ? detailsObj : null) as typeof mediaData.details
        return { parentMediaId }
    }

    // Album: the search result's id is the release group
    const releaseGroupId = mediaData.sourceId
    if (!releaseGroupId) return { parentMediaId }
    const extList = mediaExtIds.externalIds ?? []
    if (!extList.some(e => e.provider === "musicbrainz")) {
        extList.push({ provider: "musicbrainz", externalId: releaseGroupId })
    }
    mediaExtIds.externalIds = extList

    try {
        const rg = await musicBrainzClient.getReleaseGroup(releaseGroupId)
        if (rg) {
            mediaData.title = rg.title || mediaData.title
            const artistCredit = creditName(rg["artist-credit"]) || mediaData.creator
            if (artistCredit) {
                mediaData.creator = artistCredit
                mediaData.creators = [{ name: artistCredit, role: "artist" }]
            }
            const firstReleaseDate = rg["first-release-date"]
            if (firstReleaseDate) {
                const y = parseInt(firstReleaseDate.slice(0, 4), 10)
                if (!Number.isNaN(y)) mediaData.year = y
                mediaData.releaseDate = new Date(firstReleaseDate)
            }
            mediaData.imageUrl = musicBrainzClient.getCoverArtUrl(releaseGroupId)

            const mbGenres = extractReleaseGroupGenres(rg.genres)
            if (mbGenres.length > 0) {
                ;(mediaData as Record<string, unknown>).genres = mbGenres
            }

            mediaData.subtype = "album"
            mediaData.details = {
                ...detailsObj,
                format: rg["primary-type"] ?? undefined,
                formatTags: rg["secondary-types"] ?? undefined,
            }
        }
    } catch (mbErr) {
        console.warn("MusicBrainz album lookup failed; logging the search result as it is:", mbErr)
    }

    return { parentMediaId }
}

export class MusicBrainzSearchService {
    async searchAlbums(q: string, page = 1): Promise<{ results: SearchResult[]; nextStartIndex: number | null }> {
        let items: Awaited<ReturnType<typeof musicBrainzClient.searchReleaseGroups>>["items"]
        let count: number
        try {
            const res = await musicBrainzClient.searchReleaseGroups(q, page)
            items = res.items
            count = res.count
        } catch (error) {
            console.warn("MusicBrainz search failed:", error)
            throw new AppError("Music search is unavailable right now. Try again in a moment.", 502)
        }

        const mapped = items.map(rg => {
            const name = creditName(rg["artist-credit"])
            const firstDate = rg["first-release-date"] ?? ""
            return {
                mediaType: "music" as const,
                subtype: "album" as const,
                title: rg.title ?? "",
                creator: name,
                creators: name ? [{ name, role: "artist" }] : undefined,
                year: /^\d{4}/.test(firstDate) ? firstDate.slice(0, 4) : null,
                description: null,
                source: "musicbrainz",
                sourceId: rg.id,
                imageUrl: musicBrainzClient.getCoverArtUrl(rg.id),
                details: {
                    mbReleaseGroupId: rg.id,
                    ...(rg["primary-type"] ? { format: rg["primary-type"] } : {}),
                    ...(rg["secondary-types"]?.length ? { formatTags: rg["secondary-types"] } : {}),
                },
                externalIds: [{ provider: "musicbrainz", id: rg.id }],
            }
        })

        const nextStartIndex = (page - 1) * MB_SEARCH_PAGE_SIZE + items.length < count ? page + 1 : null
        return {
            results: validateSchema(searchResultsSchema, mapped),
            nextStartIndex,
        }
    }

    async searchTracks(q: string, page = 1): Promise<{ results: SearchResult[]; nextStartIndex: number | null }> {
        let items: Awaited<ReturnType<typeof musicBrainzClient.searchRecordings>>["items"]
        let count: number
        try {
            const res = await musicBrainzClient.searchRecordings(q, page)
            items = res.items
            count = res.count
        } catch (error) {
            console.warn("MusicBrainz search failed:", error)
            throw new AppError("Music search is unavailable right now. Try again in a moment.", 502)
        }

        const mapped = items.map(rec => {
            const name = creditName(rec["artist-credit"])
            const firstDate = rec["first-release-date"] ?? ""
            const rgPick = pickTrackReleaseGroup(rec.releases)
            return {
                mediaType: "music" as const,
                subtype: "track" as const,
                title: rec.title ?? "",
                creator: name,
                creators: name ? [{ name, role: "artist" }] : undefined,
                year: /^\d{4}/.test(firstDate) ? firstDate.slice(0, 4) : null,
                description: null,
                source: "musicbrainz",
                sourceId: rec.id,
                imageUrl: rgPick ? musicBrainzClient.getCoverArtUrl(rgPick.id) : null,
                details: {
                    ...(rec.length ? { durationSec: Math.round(rec.length / 1000) } : {}),
                    ...(rgPick ? { mbReleaseGroupId: rgPick.id } : {}),
                },
                externalIds: [{ provider: "musicbrainz", id: rec.id }],
            }
        })

        const nextStartIndex = (page - 1) * MB_SEARCH_PAGE_SIZE + items.length < count ? page + 1 : null
        return {
            results: validateSchema(searchResultsSchema, mapped),
            nextStartIndex,
        }
    }

    async fetchAlbumTracks(
        artist: string,
        albumName: string,
        mbid?: string,
        releaseGroupId?: string,
        userId?: string
    ): Promise<{
        album: SearchResult
        tracks: SearchResult[]
        provider: "musicbrainz" | null
    }> {
        let albumResult: SearchResult | null = null
        let tracks: SearchResult[] = []
        let provider: "musicbrainz" | null = null
        let upstreamFailed = false

        // 0. If releaseGroupId is directly provided, resolve from MusicBrainz first
        if (releaseGroupId) {
            try {
                const release = await musicBrainzClient.getReleaseByReleaseGroup(releaseGroupId)
                if (release) {
                    const mbTracks = mapReleaseTracks(release, artist)
                    if (mbTracks.length > 0) {
                        provider = "musicbrainz"
                        const caaUrl = musicBrainzClient.getCoverArtUrl(releaseGroupId)
                        const albumArtist = creditName(release["artist-credit"]) || artist
                        const albumYear = release.date && /^\d{4}/.test(release.date) ? release.date.slice(0, 4) : null

                        albumResult = {
                            mediaType: "music",
                            title: release.title,
                            creator: albumArtist,
                            creators: albumArtist ? [{ name: albumArtist, role: "artist" }] : undefined,
                            year: albumYear,
                            description: null,
                            source: "musicbrainz",
                            sourceId: releaseGroupId,
                            subtype: "album",
                            imageUrl: caaUrl,
                            details: {},
                            externalIds: [
                                { provider: "musicbrainz", id: releaseGroupId },
                                ...(release.id ? [{ provider: "musicbrainz", id: release.id }] : []),
                            ],
                        }

                        tracks = mbTracks.map(t => ({
                            ...t,
                            imageUrl: albumResult?.imageUrl ?? caaUrl,
                        }))
                    }
                }
            } catch (rgError) {
                upstreamFailed = true
                console.warn("MusicBrainz release-group lookup failed:", rgError)
            }
        }

        // 1. MusicBrainz fallback if no tracks yet
        if (tracks.length === 0 && !upstreamFailed) {
            try {
                let release: MusicBrainzRelease | null = null
                if (mbid) {
                    release = await musicBrainzClient.getRelease(mbid)
                    if (!release) {
                        release = await musicBrainzClient.getReleaseByReleaseGroup(mbid)
                    }
                }
                if (!release && (albumName || artist)) {
                    const searchArtist = artist || ""
                    const searchAlbum = albumName || ""
                    if (searchAlbum) {
                        const foundMbid = await musicBrainzClient.searchRelease(searchArtist, searchAlbum)
                        if (foundMbid) {
                            release = await musicBrainzClient.getRelease(foundMbid)
                        }
                    }
                }

                if (release) {
                    const mbTracks = mapReleaseTracks(release, artist || "")
                    if (mbTracks.length > 0) {
                        provider = "musicbrainz"
                        // An album is stored under its release group (as search returns it), never under one release:
                        // a track logged from this tracklist creates its parent album from this result
                        const rgId = release["release-group"]?.id ?? null
                        const caaUrl = rgId ? musicBrainzClient.getCoverArtUrl(rgId) : null
                        const albumArtist = creditName(release["artist-credit"]) || artist
                        const albumYear = release.date && /^\d{4}/.test(release.date) ? release.date.slice(0, 4) : null
                        albumResult = {
                            mediaType: "music",
                            subtype: "album",
                            title: release.title,
                            creator: albumArtist,
                            creators: albumArtist ? [{ name: albumArtist, role: "artist" }] : undefined,
                            year: albumYear,
                            description: null,
                            source: "musicbrainz",
                            sourceId: rgId ?? release.id,
                            imageUrl: caaUrl,
                            details: {},
                            externalIds: [
                                ...(rgId ? [{ provider: "musicbrainz", id: rgId }] : []),
                                { provider: "musicbrainz", id: release.id },
                            ],
                        }

                        tracks = mbTracks.map(t => ({
                            ...t,
                            imageUrl: albumResult?.imageUrl ?? caaUrl,
                        }))
                    }
                }
            } catch (mbError) {
                upstreamFailed = true
                console.warn("MusicBrainz fallback failed:", mbError)
            }
        }

        if (tracks.length === 0 && upstreamFailed) {
            throw new AppError("MusicBrainz is unavailable", 503)
        }

        // Fallback albumResult if still null
        if (!albumResult) {
            albumResult = {
                mediaType: "music",
                subtype: "album",
                title: albumName || "Unknown album",
                creator: artist || null,
                creators: artist ? [{ name: artist, role: "artist" }] : undefined,
                year: null,
                description: null,
                source: provider || "musicbrainz",
                sourceId: mbid || `${artist}:${albumName}`,
                imageUrl: null,
                details: {},
                ...(mbid ? { externalIds: [{ provider: "musicbrainz", id: mbid }] } : {}),
            }
        }

        // 2. Attach myLog and inLibrary for tracks and album
        const isValidUuid = (id: string | null | undefined): id is string =>
            Boolean(id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))

        if (tracks.length > 0 && provider) {
            const trackSourceIds = tracks.map(t => t.sourceId)
            const extIds = await prisma.mediaExternalId.findMany({
                where: {
                    provider: "musicbrainz",
                    externalId: { in: trackSourceIds },
                    media: {
                        user: { username: "system" },
                    },
                },
                select: { mediaId: true, externalId: true },
            })

            const mediaIdBySourceId = new Map<string, string>()
            for (const e of extIds) {
                if (e.externalId) mediaIdBySourceId.set(e.externalId, e.mediaId)
            }

            const mediaIds = Array.from(mediaIdBySourceId.values())
            const userLogs = (isValidUuid(userId) && mediaIds.length > 0) ? await prisma.userLogs.findMany({
                where: {
                    userId,
                    mediaId: { in: mediaIds },
                },
                select: { id: true, mediaId: true, rating: true, status: true, _count: { select: { entries: true } } },
            }) : []

            const logByMediaId = new Map<string, { id: string; rating: number | null; status: string | null; entryCount: number }>()
            for (const l of userLogs) {
                logByMediaId.set(l.mediaId, { id: l.id, rating: l.rating, status: l.status, entryCount: l._count.entries })
            }

            for (const track of tracks) {
                const mId = track.sourceId ? mediaIdBySourceId.get(track.sourceId) : undefined
                const log = mId != null ? logByMediaId.get(mId) ?? null : null
                track.myLog = log
                track.inLibrary = Boolean(log)
            }
        }

        if (isValidUuid(userId) && albumResult.sourceId) {
            const extIds = [
                albumResult.sourceId,
                ...(albumResult.externalIds?.filter(e => e.provider === "musicbrainz").map(e => e.id) ?? []),
            ]
            const albumExt = await prisma.mediaExternalId.findFirst({
                where: {
                    provider: "musicbrainz",
                    externalId: { in: Array.from(new Set(extIds)) },
                    media: {
                        logs: { some: { userId } },
                    },
                },
                select: { mediaId: true },
            })
            albumResult.inLibrary = Boolean(albumExt)
        }

        return {
            album: validateSchema(searchResultSchema, albumResult),
            tracks: validateSchema(searchResultsSchema, tracks),
            provider,
        }
    }
}

export const musicBrainzSearchService = new MusicBrainzSearchService()
