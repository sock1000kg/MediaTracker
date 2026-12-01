import prisma from "@/prismaClient.js"
import type { createMediaAndLogSchema } from "@/schemas/search/searchSchemas.js"
import type { z } from "zod"
import { musicBrainzClient, extractReleaseGroupGenres, creditName } from "@/services/search/musicBrainzClient.js"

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
        const albumId = typeof detailsObj.mbReleaseGroupId === "string" && detailsObj.mbReleaseGroupId ? detailsObj.mbReleaseGroupId : null
        // The album's id only links the track: left in the details it would become the track's own external id
        delete detailsObj.mbReleaseGroupId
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
