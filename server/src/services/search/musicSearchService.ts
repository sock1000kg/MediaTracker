import { searchResultsSchema, searchResultSchema, SearchResult } from "@/schemas/search/searchSchemas.js"
import { validateSchema } from "@/utilities.js"
import { AppError } from "@/api/domain/error.js"
import { musicBrainzService, MusicBrainzRelease } from "./musicBrainzService.js"
import { musicBrainzClient, creditName, MB_SEARCH_PAGE_SIZE } from "./musicBrainzClient.js"
import prisma from "@/prismaClient.js"

function pickTrackReleaseGroup(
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

export class MusicSearchService {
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

        // 0. If releaseGroupId is directly provided, resolve from MusicBrainz first
        if (releaseGroupId) {
            try {
                const release = await musicBrainzService.getReleaseByReleaseGroup(releaseGroupId)
                if (release) {
                    const mbTracks = musicBrainzService.mapReleaseTracks(release, artist)
                    if (mbTracks.length > 0) {
                        provider = "musicbrainz"
                        const caaUrl = musicBrainzClient.getCoverArtUrl(releaseGroupId) || musicBrainzService.getCoverArtUrl(release.id)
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
                console.warn("MusicBrainz release-group lookup failed:", rgError)
            }
        }

        // 1. MusicBrainz fallback if no tracks yet
        if (tracks.length === 0) {
            try {
                let release: MusicBrainzRelease | null = null
                if (mbid) {
                    release = await musicBrainzService.getRelease(mbid)
                    if (!release) {
                        release = await musicBrainzService.getReleaseByReleaseGroup(mbid)
                    }
                }
                if (!release && (albumName || artist)) {
                    const searchArtist = artist || ""
                    const searchAlbum = albumName || ""
                    if (searchAlbum) {
                        const foundMbid = await musicBrainzService.searchRelease(searchArtist, searchAlbum)
                        if (foundMbid) {
                            release = await musicBrainzService.getRelease(foundMbid)
                        }
                    }
                }

                if (release) {
                    const mbTracks = musicBrainzService.mapReleaseTracks(release, artist || "")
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
                console.warn("MusicBrainz fallback failed:", mbError)
            }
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

export const musicSearchService = new MusicSearchService()
