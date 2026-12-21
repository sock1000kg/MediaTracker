import { z } from "zod"
import { RateLimiter, musicBrainzLimiter } from "./rateLimiter.js"
import { providerFetch } from "@/providers/providerFetch.js"

export const MB_BASE_URL = "https://musicbrainz.org/ws/2"
/** Results per album or track search page. */
export const MB_SEARCH_PAGE_SIZE = 25

export { RateLimiter }

export const mbReleaseGroupGenreSchema = z.object({
    id: z.string().optional(),
    name: z.string(),
    count: z.number().optional(),
    "vote-count": z.number().optional(),
})

/** Every MusicBrainz artist credit: names plus the joinphrase between them (" & ", " feat. "). Join with creditName. */
export const mbArtistCreditSchema = z.array(z.object({ name: z.string(), joinphrase: z.string().optional() }))

export const mbReleaseGroupDetailSchema = z.object({
    id: z.string(),
    title: z.string(),
    "primary-type": z.string().nullable().optional(),
    "secondary-types": z.array(z.string()).optional(),
    "first-release-date": z.string().optional(),
    "artist-credit": mbArtistCreditSchema.optional(),
    genres: z.array(mbReleaseGroupGenreSchema).optional(),
})

export type MbReleaseGroupDetail = z.infer<typeof mbReleaseGroupDetailSchema>

export function extractReleaseGroupGenres(genres?: Array<{ name: string; count?: number; "vote-count"?: number }>): string[] {
    if (!genres || genres.length === 0) return []
    const cleaned = genres
        .map(g => ({
            name: g.name.trim(),
            count: g.count ?? g["vote-count"] ?? 0,
        }))
        .filter(g => Boolean(g.name))
        .sort((a, b) => b.count - a.count)

    const seen = new Set<string>()
    const top: string[] = []
    for (const g of cleaned) {
        const lower = g.name.toLowerCase()
        if (seen.has(lower)) continue
        seen.add(lower)
        top.push(g.name)
        if (top.length === 5) break
    }
    return top
}

export const mbReleaseGroupSchema = z.object({
    id: z.string(),
    title: z.string().optional(),
    "primary-type": z.string().nullable().optional(),
    "secondary-types": z.array(z.string()).nullable().optional(),
    "type-id": z.string().optional(),
})

export const mbRecordingSearchReleaseSchema = z.object({
    id: z.string(),
    title: z.string().optional(),
    status: z.string().nullable().optional(),
    "release-group": mbReleaseGroupSchema.nullable().optional(),
})

export const mbRecordingSearchItemSchema = z.object({
    id: z.string(),
    score: z.number().optional(),
    title: z.string().optional(),
    length: z.number().nullable().optional(),
    "first-release-date": z.string().optional(),
    "artist-credit": mbArtistCreditSchema.optional(),
    releases: z.array(mbRecordingSearchReleaseSchema).optional(),
})

export const mbRecordingSearchResponseSchema = z.object({
    count: z.number().optional(),
    recordings: z.array(mbRecordingSearchItemSchema).optional(),
})

export const mbReleaseGroupSearchResponseSchema = z.object({
    count: z.number().optional(),
    "release-groups": z.array(z.object({
        id: z.string(),
        title: z.string().optional(),
        score: z.number().optional(),
        "primary-type": z.string().nullable().optional(),
        "secondary-types": z.array(z.string()).nullable().optional(),
        "first-release-date": z.string().optional(),
        "artist-credit": mbArtistCreditSchema.optional(),
    })).optional(),
})

export const mbTrackSchema = z.object({
    id: z.string(),
    position: z.number().optional(),
    number: z.string().optional(),
    title: z.string().optional(),
    length: z.number().nullable().optional(),
    recording: z.object({
        id: z.string(),
        title: z.string().optional(),
        length: z.number().nullable().optional(),
    }).optional(),
    "artist-credit": mbArtistCreditSchema.optional(),
})

export const mbMediumSchema = z.object({
    position: z.number().optional(),
    tracks: z.array(mbTrackSchema).optional(),
})

export const mbReleaseDetailSchema = z.object({
    id: z.string(),
    title: z.string(),
    date: z.string().optional(),
    media: z.array(mbMediumSchema).optional(),
    "artist-credit": mbArtistCreditSchema.optional(),
    "release-group": mbReleaseGroupSchema.nullable().optional(),
})

export type MbReleaseDetail = z.infer<typeof mbReleaseDetailSchema>

export type MusicBrainzTrack = {
    id: string
    position?: number
    number?: string
    title: string
    length?: number | null
    recording?: {
        id: string
        title: string
        length?: number | null
    }
    "artist-credit"?: Array<{ name: string; joinphrase?: string }>
}

export type MusicBrainzMedium = {
    position?: number
    tracks?: MusicBrainzTrack[]
}

export type MusicBrainzRelease = {
    id: string
    title: string
    date?: string
    media?: MusicBrainzMedium[]
    "artist-credit"?: Array<{ name: string; joinphrase?: string }>
    "release-group"?: {
        id: string
        title?: string
        "primary-type"?: string | null
    } | null
}

export const mbRecordingDetailSchema = z.object({
    id: z.string(),
    title: z.string(),
    length: z.number().nullable().optional(),
    "first-release-date": z.string().optional(),
    "artist-credit": mbArtistCreditSchema.optional(),
    releases: z.array(z.object({
        id: z.string(),
        status: z.string().nullable().optional(),
        "release-group": z.object({
            id: z.string(),
            "primary-type": z.string().nullable().optional(),
            "secondary-types": z.array(z.string()).nullable().optional(),
        }).optional(),
    })).optional(),
})

export type MbRecordingDetail = z.infer<typeof mbRecordingDetailSchema>

/** Escapes Lucene query syntax so a title can be used unquoted (loose word match) in a MusicBrainz search. */
export function escapeLucene(text: string): string {
    return text.replace(/([+\-!(){}[\]^"~*?:\\/]|&&|\|\|)/g, "\\$1")
}

export function creditName(credit?: { name: string; joinphrase?: string }[]): string | null {
    return credit?.map(c => c.name + (c.joinphrase ?? "")).join("").trim() || null
}

/** A non-2xx MusicBrainz response; `status` lets callers tell "not found" (404) from "down". */
export class MusicBrainzHttpError extends Error {
    constructor(readonly status: number) {
        super(`MusicBrainz request failed with status ${status}`)
    }
}

export class MusicBrainzClient {
    readonly baseUrl = MB_BASE_URL
    readonly limiter = musicBrainzLimiter

    getCoverArtUrl(releaseGroupId: string): string {
        return `https://coverartarchive.org/release-group/${releaseGroupId}/front-250`
    }

    async fetchJson(url: string): Promise<unknown> {
        const u = new URL(url)
        u.searchParams.set("fmt", "json")

        try {
            // Timeout, rate limit and retries come from the provider registry
            const res = await providerFetch("musicbrainz", u, {
                allow404: true,
                allowHttpErrors: true,
            })

            if (!res.ok) {
                throw new MusicBrainzHttpError(res.status)
            }
            return await res.json()
        } catch (err) {
            if (err instanceof MusicBrainzHttpError) throw err
            console.warn(`MusicBrainz request failed for ${url}:`, err)
            throw new MusicBrainzHttpError(503)
        }
    }

    async getRelease(mbid: string): Promise<MusicBrainzRelease | null> {
        try {
            const data = await this.fetchJson(`${this.baseUrl}/release/${encodeURIComponent(mbid)}?inc=recordings+release-groups`)
            const parsed = mbReleaseDetailSchema.parse(data)
            return parsed as MusicBrainzRelease
        } catch (error) {
            if (error instanceof MusicBrainzHttpError && error.status === 404) {
                return null
            }
            console.warn(`MusicBrainz release lookup failed for mbid ${mbid}:`, error)
            throw error
        }
    }

    async searchRelease(artist: string, album: string): Promise<string | null> {
        try {
            const query = `release:"${album.replace(/"/g, '\\"')}" AND artist:"${artist.replace(/"/g, '\\"')}"`
            const u = new URL(`${this.baseUrl}/release/`)
            u.searchParams.set("query", query)
            u.searchParams.set("limit", "1")

            const data = await this.fetchJson(u.toString()) as { releases?: Array<{ id: string }> }
            if (data?.releases && data.releases.length > 0 && data.releases[0].id) {
                return data.releases[0].id
            }
            return null
        } catch (error) {
            if (error instanceof MusicBrainzHttpError && error.status === 404) {
                return null
            }
            console.warn(`MusicBrainz search failed for ${artist} - ${album}:`, error)
            throw error
        }
    }

    async getReleaseByReleaseGroup(releaseGroupId: string): Promise<MusicBrainzRelease | null> {
        try {
            const u = new URL(`${this.baseUrl}/release`)
            u.searchParams.set("release-group", releaseGroupId.trim())
            u.searchParams.set("limit", "100")
            const data = await this.fetchJson(u.toString()) as { releases?: Array<{ id: string; status?: string; date?: string }> }
            const releases = data?.releases ?? []
            if (releases.length === 0) return null

            const official = releases.filter(r => r.status?.toLowerCase() === "official")
            const pool = official.length > 0 ? official : releases

            pool.sort((a, b) => {
                if (a.date && b.date) return a.date.localeCompare(b.date)
                if (a.date) return -1
                if (b.date) return 1
                return 0
            })

            const chosen = pool[0]
            if (!chosen?.id) return null
            return this.getRelease(chosen.id)
        } catch (error) {
            if (error instanceof MusicBrainzHttpError && error.status === 404) {
                return null
            }
            console.warn(`MusicBrainz release-group lookup failed for ${releaseGroupId}:`, error)
            throw error
        }
    }

    async getRecording(recordingId: string): Promise<MbRecordingDetail | null> {
        const clean = recordingId?.trim()
        if (!clean) return null
        try {
            const json = await this.fetchJson(
                `${this.baseUrl}/recording/${encodeURIComponent(clean)}?inc=artist-credits+releases+release-groups`
            )
            return mbRecordingDetailSchema.parse(json)
        } catch (error) {
            if (error instanceof MusicBrainzHttpError && error.status === 404) {
                return null
            }
            throw error
        }
    }

    /**
     * Fetches details of a release group including genres and artists.
     */
    async getReleaseGroup(releaseGroupId: string): Promise<MbReleaseGroupDetail | null> {
        const clean = releaseGroupId?.trim()
        if (!clean) return null
        try {
            const u = new URL(`${this.baseUrl}/release-group/${encodeURIComponent(clean)}`)
            u.searchParams.set("inc", "genres+artists")
            const json = await this.fetchJson(u.toString())
            return mbReleaseGroupDetailSchema.parse(json)
        } catch (error) {
            console.warn(`MusicBrainz release-group lookup failed for ${clean}:`, error)
            return null
        }
    }

    async searchReleaseGroups(q: string, page: number) {
        const escaped = escapeLucene(q)
        const offset = (page - 1) * MB_SEARCH_PAGE_SIZE
        const u = new URL(`${this.baseUrl}/release-group/`)
        u.searchParams.set("query", `(releasegroup:(${escaped}) OR artist:(${escaped})) AND NOT primarytype:single`)
        u.searchParams.set("limit", String(MB_SEARCH_PAGE_SIZE))
        u.searchParams.set("offset", String(offset))

        const json = await this.fetchJson(u.toString())
        const parsed = mbReleaseGroupSearchResponseSchema.parse(json)
        const items = parsed["release-groups"] ?? []
        return {
            items,
            count: parsed.count ?? items.length,
        }
    }

    async searchRecordings(q: string, page: number) {
        const escaped = escapeLucene(q)
        const offset = (page - 1) * MB_SEARCH_PAGE_SIZE
        const u = new URL(`${this.baseUrl}/recording/`)
        u.searchParams.set("query", `recording:(${escaped}) OR artist:(${escaped})`)
        u.searchParams.set("limit", String(MB_SEARCH_PAGE_SIZE))
        u.searchParams.set("offset", String(offset))

        const json = await this.fetchJson(u.toString())
        const parsed = mbRecordingSearchResponseSchema.parse(json)
        const items = parsed.recordings ?? []
        return {
            items,
            count: parsed.count ?? items.length,
        }
    }
}

export const musicBrainzClient = new MusicBrainzClient()

export function buildMusicBrainzUrl(id: string, type: "release-group" | "recording" | "release" = "release-group"): string {
    return `https://musicbrainz.org/${type}/${encodeURIComponent(id)}`
}

export function buildMusicBrainzReleaseGroupUrl(releaseGroupId: string): string {
    return buildMusicBrainzUrl(releaseGroupId, "release-group")
}

export function buildMusicBrainzRecordingUrl(recordingId: string): string {
    return buildMusicBrainzUrl(recordingId, "recording")
}
