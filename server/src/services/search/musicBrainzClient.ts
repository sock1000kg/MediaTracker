import { z } from "zod"
import { RateLimiter, musicBrainzLimiter } from "./rateLimiter.js"
import { providerFetch } from "@/providers/providerFetch.js"

export const MB_BASE_URL = "https://musicbrainz.org/ws/2"
/** Results per album or track search page. */
export const MB_SEARCH_PAGE_SIZE = 25

export { RateLimiter }

export class LruCache<K, V> {
    private readonly max: number
    private readonly map: Map<K, V>

    constructor(max = 1000) {
        this.max = max
        this.map = new Map()
    }

    get(key: K): V | undefined {
        if (!this.map.has(key)) return undefined
        const val = this.map.get(key)!
        this.map.delete(key)
        this.map.set(key, val)
        return val
    }

    has(key: K): boolean {
        return this.map.has(key)
    }

    set(key: K, val: V): void {
        if (this.map.has(key)) {
            this.map.delete(key)
        } else if (this.map.size >= this.max) {
            const firstKey = this.map.keys().next().value
            if (firstKey !== undefined) {
                this.map.delete(firstKey)
            }
        }
        this.map.set(key, val)
    }

    clear(): void {
        this.map.clear()
    }

    get size(): number {
        return this.map.size
    }
}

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

export const mbReleaseSearchItemSchema = z.object({
    id: z.string(),
    title: z.string().optional(),
    status: z.string().nullable().optional(),
    "release-group": mbReleaseGroupSchema.nullable().optional(),
})

export const mbReleaseSearchResponseSchema = z.object({
    count: z.number().optional(),
    releases: z.array(mbReleaseSearchItemSchema).optional(),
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

export type ResolveReleaseGroupsResult = {
    groups: Map<string, string | null>
    failed: Set<string>
}

export type ReleaseGroupResult =
    | { status: "found"; releaseGroupId: string }
    | { status: "none" }
    | { status: "failed" }

export type TrackCoverResult =
    | { status: "found"; imageUrl: string }
    | { status: "none" }
    | { status: "failed" }

export type TrackRecordingResult =
    | {
        status: "found"
        recordingId: string
        title: string
        artist: string | null
        lengthMs: number | null
        releaseGroupId: string | null
        imageUrl: string | null
    }
    | { status: "none" }
    | { status: "failed" }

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
    readonly releaseGroupCache = new LruCache<string, string | null>(2000)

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
            throw new MusicBrainzHttpError(503)
        }
    }

    /**
     * Resolves a list of release mbids to their release-group IDs in batches of <= 25.
     * Caches release-id -> release-group ID to avoid re-querying.
     * On failure or timeout, failed mbids are recorded in `failed` and NOT cached.
     * Used by search only (one request covers a whole results page). Ids the search index doesn't know come back
     * null and are NOT cached: merged releases (see resolveReleaseGroupForRelease) are missing from the index, and
     * a later log/refresh of the same album should still get its direct lookup.
     */
    async resolveReleaseGroups(releaseMbids: string[]): Promise<ResolveReleaseGroupsResult> {
        const groups = new Map<string, string | null>()
        const failed = new Set<string>()
        const uncached: string[] = []

        for (const raw of releaseMbids) {
            const mbid = raw?.trim()
            if (!mbid) continue
            if (this.releaseGroupCache.has(mbid)) {
                groups.set(mbid, this.releaseGroupCache.get(mbid) ?? null)
            } else if (!uncached.includes(mbid)) {
                uncached.push(mbid)
            }
        }

        if (uncached.length === 0) {
            return { groups, failed }
        }

        // Upstream constraint: MusicBrainz Lucene query parser limits query string complexity;
        // batching in chunks of <= 25 prevents URL overflow and 400 Bad Request responses.
        const chunkSize = 25
        for (let i = 0; i < uncached.length; i += chunkSize) {
            const chunk = uncached.slice(i, i + chunkSize)
            try {
                const query = `reid:(${chunk.join(" OR ")})`
                const u = new URL(`${this.baseUrl}/release/`)
                u.searchParams.set("query", query)
                u.searchParams.set("limit", "100")

                const json = await this.fetchJson(u.toString())
                const parsed = mbReleaseSearchResponseSchema.parse(json)
                const releases = parsed.releases ?? []

                const foundMap = new Map<string, string | null>()
                for (const rel of releases) {
                    const rgid = rel["release-group"]?.id ?? null
                    foundMap.set(rel.id, rgid)
                }

                for (const mbid of chunk) {
                    if (!foundMap.has(mbid)) continue
                    const rgid = foundMap.get(mbid) ?? null
                    this.releaseGroupCache.set(mbid, rgid)
                    groups.set(mbid, rgid)
                }
            } catch (error) {
                console.warn("MusicBrainz release group lookup failed:", error)
                for (const mbid of chunk) {
                    failed.add(mbid)
                }
                continue
            }

            for (const mbid of chunk) {
                if (!groups.has(mbid)) groups.set(mbid, null)
            }
        }

        return { groups, failed }
    }

    /**
     * Helper to resolve a single release mbid to a release-group ID.
     * Returns:
     * - { status: "found", releaseGroupId: string } if found
     * - { status: "none" } if release is definitively not found or has no release-group
     * - { status: "failed" } if request failed (network error, timeout, 503, etc.)
     */
    async resolveReleaseGroupForRelease(mbid: string): Promise<ReleaseGroupResult> {
        const clean = mbid?.trim()
        if (!clean) return { status: "none" }
        const cached = this.releaseGroupCache.get(clean)
        if (cached) return { status: "found", releaseGroupId: cached }

        // A direct lookup, not a search: when MusicBrainz merges two releases, the old id (often the one Last.fm
        // still hands out, e.g. DAMN.) 301-redirects to the surviving release here (fetch follows it), while the
        // search index has forgotten it. Only a 404 means the release is really gone.
        try {
            const json = await this.fetchJson(`${this.baseUrl}/release/${encodeURIComponent(clean)}?inc=release-groups`)
            const rgid = mbReleaseSearchItemSchema.parse(json)["release-group"]?.id ?? null
            if (!rgid) return { status: "none" }
            this.releaseGroupCache.set(clean, rgid)
            return { status: "found", releaseGroupId: rgid }
        } catch (error) {
            if (error instanceof MusicBrainzHttpError && (error.status === 404 || error.status === 400)) {
                return { status: "none" }
            }
            console.warn("MusicBrainz release lookup failed:", error)
            return { status: "failed" }
        }
    }

    /**
     * Finds an album's release group by artist + title, for albums that came with no MusicBrainz id.
     * Takes MusicBrainz's best match when its relevance score is 90 or more, the same bar as the track search.
     */
    async searchReleaseGroup(artist: string, title: string): Promise<ReleaseGroupResult> {
        const cleanArtist = artist?.trim()
        const cleanTitle = title?.trim()
        if (!cleanArtist || !cleanTitle) return { status: "none" }
        try {
            const u = new URL(`${this.baseUrl}/release-group/`)
            u.searchParams.set("query", `releasegroup:(${escapeLucene(cleanTitle)}) AND artist:"${cleanArtist.replace(/"/g, '\\"')}"`)
            u.searchParams.set("limit", "5")
            const groups = mbReleaseGroupSearchResponseSchema.parse(await this.fetchJson(u.toString()))["release-groups"] ?? []
            const best = groups.find((g) => (g.score ?? 0) >= 90)
            return best ? { status: "found", releaseGroupId: best.id } : { status: "none" }
        } catch (error) {
            console.warn(`MusicBrainz release-group search failed for "${cleanArtist} - ${cleanTitle}":`, error)
            return { status: "failed" }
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

    /**
     * Resolves recording data for a track by searching recordings with artist + title.
     * Prefers an official release whose release group's primary type is Album, then EP/Single.
     */
    async resolveTrackRecording(artist: string, title: string): Promise<TrackRecordingResult> {
        const cleanArtist = artist?.trim()
        const cleanTitle = title?.trim()
        if (!cleanArtist || !cleanTitle) return { status: "none" }

        try {
            const escapedArtist = cleanArtist.replace(/"/g, '\\"')
            const search = async (query: string) => {
                const u = new URL(`${this.baseUrl}/recording/`)
                u.searchParams.set("query", query)
                u.searchParams.set("limit", "25")
                return mbRecordingSearchResponseSchema.parse(await this.fetchJson(u.toString())).recordings ?? []
            }

            // First: a loose title match limited to official, non-live releases. An exact phrase misses spelling
            // drift between Last.fm and MusicBrainz ("15 Steps" vs the studio "15 Step"), and popular tracks have
            // dozens of live bootleg recordings that crowd the studio one out of the first page.
            // Then: the exact phrase with no filters, for tracks that only exist on unofficial or live releases.
            // MusicBrainz's own relevance score keeps the loose match from wandering to another song that shares a
            // word ("Love" → "Love Song"): "15 Step" scores 99 for "15 Steps".
            let recordings = (await search(
                `recording:(${escapeLucene(cleanTitle)}) AND artist:"${escapedArtist}" AND status:official AND NOT secondarytype:live`
            )).filter((r) => (r.score ?? 100) >= 90)
            if (recordings.length === 0) {
                recordings = await search(`recording:"${cleanTitle.replace(/"/g, '\\"')}" AND artist:"${escapedArtist}"`)
            }

            let bestRecording: (typeof recordings)[0] | null = null
            let bestReleaseGroupId: string | null = null
            let bestScore = -1

            for (const rec of recordings) {
                const releases = rec.releases ?? []
                if (releases.length === 0) {
                    if (bestScore < 0) {
                        bestScore = 0
                        bestRecording = rec
                    }
                    continue
                }

                for (const rel of releases) {
                    const rg = rel["release-group"]
                    if (!rg?.id) {
                        if (bestScore < 5) {
                            bestScore = 5
                            bestRecording = rec
                        }
                        continue
                    }

                    const isOfficial = (rel.status || "").toLowerCase() === "official"
                    const primaryType = (rg["primary-type"] || "").toLowerCase()

                    let score = 10
                    if (isOfficial) {
                        if (primaryType === "album") score = 100
                        else if (primaryType === "ep" || primaryType === "single") score = 80
                        else score = 60
                    } else {
                        if (primaryType === "album") score = 50
                        else if (primaryType === "ep" || primaryType === "single") score = 40
                        else score = 30
                    }
                    // A studio album beats a compilation, soundtrack or live album of the same status
                    if ((rg["secondary-types"] ?? []).length > 0) score -= 15

                    if (score > bestScore) {
                        bestScore = score
                        bestRecording = rec
                        bestReleaseGroupId = rg.id
                    }
                }
            }

            if (bestRecording) {
                const artistCredit = creditName(bestRecording["artist-credit"]) || cleanArtist
                const imageUrl = bestReleaseGroupId ? this.getCoverArtUrl(bestReleaseGroupId) : null
                return {
                    status: "found",
                    recordingId: bestRecording.id,
                    title: bestRecording.title || cleanTitle,
                    artist: artistCredit,
                    lengthMs: bestRecording.length ?? null,
                    releaseGroupId: bestReleaseGroupId,
                    imageUrl,
                }
            }
            return { status: "none" }
        } catch (error) {
            console.warn(`MusicBrainz track recording resolution failed for "${cleanArtist} - ${cleanTitle}":`, error)
            return { status: "failed" }
        }
    }

    /**
     * Resolves cover for a track by searching recordings with artist + title.
     * Prefers an official release whose release group's primary type is Album, then EP/Single.
     * Returns:
     * - { status: "found", imageUrl: string } if found
     * - { status: "none" } if no match found in MusicBrainz
     * - { status: "failed" } if request failed (network error, timeout, 503, etc.)
     * "Failure never erases": callers must distinguish "failed" from "none" so transient errors never overwrite or erase existing artwork.
     */
    async resolveTrackCover(artist: string, title: string): Promise<TrackCoverResult> {
        const res = await this.resolveTrackRecording(artist, title)
        if (res.status === "failed") return { status: "failed" }
        if (res.status === "found" && res.imageUrl) return { status: "found", imageUrl: res.imageUrl }
        return { status: "none" }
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
