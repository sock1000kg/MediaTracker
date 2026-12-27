import { AppError } from "@/api/domain/error.js"
import prisma from "@/prismaClient.js"
import { providerFetch } from "@/providers/providerFetch.js"
import type { SearchResult } from "@/schemas/search/searchSchemas.js"
import { readPreferences } from "@/schemas/userSchemas.js"
import { resolveSteamId } from "@/services/imports/steamImportService.js"

export type ActivitySource = "listenbrainz" | "steam" | "anilist"

export type ActivitySourceStatus = {
    configured: boolean
    status: "ok" | "error" | "missing_key" | "unconfigured"
    error?: string
}

export interface ActivityItem {
    id: string                  // deterministic key, e.g. "steam:620" or "lb:<mbid|slug>"
    source: ActivitySource
    mediaType: "music" | "game" | "anime" | "manga"
    subtype?: "album" | "track" | null
    title: string
    creator: string | null
    year: string | null
    imageUrl: string | null
    externalId: { provider: string; id: string } | null
    activityAt: string | null   // ISO timestamp of recent activity
    subtitle: string            // e.g. "4 listens", "3.2h past 2 weeks", "Ep 8 · Watching"
    alreadyLogged: boolean
    /** Pre-built SearchResult payload ready for PUT /media/media-log via LogJournalDialog */
    mediaResult: SearchResult
}

export interface ActivityFeedResponse {
    items: ActivityItem[]
    sources: Record<ActivitySource, ActivitySourceStatus>
}

interface ListenBrainzMbidMapping {
    release_mbid?: string
    release_group_mbid?: string
    caa_release_mbid?: string
    recording_mbid?: string
}

interface ListenBrainzAdditionalInfo {
    release_mbid?: string
    release_group_mbid?: string
    recording_mbid?: string
}

interface ListenBrainzListen {
    listened_at?: number
    track_metadata?: {
        artist_name?: string
        track_name?: string
        release_name?: string
        mbid_mapping?: ListenBrainzMbidMapping
        additional_info?: ListenBrainzAdditionalInfo
    }
}

interface ListenBrainzResponse {
    payload?: {
        listens?: ListenBrainzListen[]
    }
}

interface SteamRecentGame {
    appid: number
    name?: string | null
    playtime_2weeks?: number | null
}

interface SteamRecentGamesResponse {
    response?: {
        total_count?: number
        games?: SteamRecentGame[]
    }
}

interface AniListMediaListEntry {
    updatedAt?: number | null
    progress?: number | null
    status?: string | null
    media?: {
        id: number
        idMal?: number | null
        type?: "ANIME" | "MANGA" | string
        title?: {
            english?: string | null
            romaji?: string | null
        } | null
        seasonYear?: number | null
        startDate?: {
            year?: number | null
        } | null
        coverImage?: {
            large?: string | null
        } | null
    } | null
}

interface AniListRecentResponse {
    data?: {
        Page?: {
            mediaList?: AniListMediaListEntry[]
        }
    }
    errors?: Array<{ message?: string }>
}

const ANILIST_RECENT_QUERY = `
query ($userName: String) {
  Page(page: 1, perPage: 20) {
    mediaList(userName: $userName, sort: UPDATED_TIME_DESC) {
      updatedAt
      progress
      status
      media {
        id
        idMal
        type
        title {
          english
          romaji
        }
        seasonYear
        startDate {
          year
        }
        coverImage {
          large
        }
      }
    }
  }
}
`

const ANILIST_STATUS_LABELS: Record<string, string> = {
    CURRENT: "Watching",
    PLANNING: "Planning",
    COMPLETED: "Completed",
    DROPPED: "Dropped",
    PAUSED: "Paused",
    REPEATING: "Rewatching",
}

const ANILIST_MANGA_STATUS_LABELS: Record<string, string> = {
    CURRENT: "Reading",
    PLANNING: "Planning",
    COMPLETED: "Completed",
    DROPPED: "Dropped",
    PAUSED: "Paused",
    REPEATING: "Rereading",
}

function normalizeKey(value: string): string {
    return value.toLowerCase().trim().replace(/\s+/g, " ")
}

function slugify(value: string): string {
    return value
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
}

function toIsoTimestamp(unixSeconds: number | null | undefined): string | null {
    if (typeof unixSeconds !== "number" || !Number.isFinite(unixSeconds) || unixSeconds <= 0) {
        return null
    }
    return new Date(unixSeconds * 1000).toISOString()
}

function formatAniListSubtitle(kind: "anime" | "manga", progress: number | null | undefined, status: string | null | undefined): string {
    const labels = kind === "manga" ? ANILIST_MANGA_STATUS_LABELS : ANILIST_STATUS_LABELS
    const statusLabel = status ? (labels[status] ?? status) : null
    const parts: string[] = []
    if (typeof progress === "number" && Number.isFinite(progress) && progress > 0) {
        parts.push(kind === "manga" ? `Ch ${progress}` : `Ep ${progress}`)
    }
    if (statusLabel) {
        parts.push(statusLabel)
    }
    return parts.length > 0 ? parts.join(" · ") : "Updated"
}

export async function fetchListenBrainzRecent(username: string): Promise<ActivityItem[]> {
    const url = `https://api.listenbrainz.org/1/user/${encodeURIComponent(username)}/listens?count=50`
    const res = await providerFetch("listenbrainz", url)
    const data = (await res.json()) as ListenBrainzResponse
    const listens = data?.payload?.listens ?? []

    interface ListenGroup {
        id: string
        subtype: "album" | "track"
        title: string
        creator: string | null
        mbid: string | null
        imageUrl: string | null
        count: number
        latestAt: number
    }

    const groups = new Map<string, ListenGroup>()

    for (const listen of listens) {
        const meta = listen.track_metadata
        if (!meta) continue

        const artist = meta.artist_name?.trim() || null
        const releaseName = meta.release_name?.trim() || null
        const trackName = meta.track_name?.trim() || null
        const isAlbum = Boolean(releaseName)
        const title = releaseName ?? trackName
        if (!title) continue

        const mapping = meta.mbid_mapping
        const addInfo = meta.additional_info
        const releaseGroupMbid = mapping?.release_group_mbid?.trim() || addInfo?.release_group_mbid?.trim() || null
        const releaseMbid = mapping?.release_mbid?.trim() || addInfo?.release_mbid?.trim() || null
        const caaReleaseMbid = mapping?.caa_release_mbid?.trim() || null
        const recordingMbid = mapping?.recording_mbid?.trim() || addInfo?.recording_mbid?.trim() || null

        const mbid = isAlbum
            ? (releaseGroupMbid ?? releaseMbid)
            : recordingMbid

        const groupKey = isAlbum
            ? (releaseGroupMbid ?? releaseMbid ?? `album:${normalizeKey(releaseName!)}::${normalizeKey(artist ?? "")}`)
            : (recordingMbid ?? `track:${normalizeKey(trackName!)}::${normalizeKey(artist ?? "")}`)

        const imageUrl = releaseGroupMbid
            ? `https://coverartarchive.org/release-group/${releaseGroupMbid}/front-250`
            : caaReleaseMbid
                ? `https://coverartarchive.org/release/${caaReleaseMbid}/front-250`
                : null

        const listenedAt = typeof listen.listened_at === "number" && Number.isFinite(listen.listened_at)
            ? listen.listened_at
            : 0

        const existing = groups.get(groupKey)
        if (existing) {
            existing.count += 1
            if (listenedAt > existing.latestAt) existing.latestAt = listenedAt
            if (!existing.imageUrl && imageUrl) existing.imageUrl = imageUrl
            if (!existing.mbid && mbid) existing.mbid = mbid
        } else {
            const idSuffix = mbid ?? (slugify(`${title}-${artist ?? ""}`) || "unknown")
            groups.set(groupKey, {
                id: `lb:${idSuffix}`,
                subtype: isAlbum ? "album" : "track",
                title,
                creator: artist,
                mbid,
                imageUrl,
                count: 1,
                latestAt: listenedAt,
            })
        }
    }

    return Array.from(groups.values())
        .sort((a, b) => b.latestAt - a.latestAt)
        .slice(0, 15)
        .map((g) => {
            const externalId = g.mbid ? { provider: "musicbrainz", id: g.mbid } : null
            const mediaResult: SearchResult = {
                mediaType: "music",
                subtype: g.subtype,
                title: g.title,
                creator: g.creator,
                year: null,
                description: null,
                source: "musicbrainz",
                sourceId: g.mbid ?? "",
                imageUrl: g.imageUrl,
                ...(externalId ? { externalIds: [externalId] } : {}),
            }

            return {
                id: g.id,
                source: "listenbrainz" as const,
                mediaType: "music" as const,
                subtype: g.subtype,
                title: g.title,
                creator: g.creator,
                year: null,
                imageUrl: g.imageUrl,
                externalId,
                activityAt: toIsoTimestamp(g.latestAt),
                subtitle: `${g.count} listen${g.count === 1 ? "" : "s"}`,
                alreadyLogged: false,
                mediaResult,
            }
        })
}

export async function fetchSteamRecent(userId: string, rawSteamId: string): Promise<ActivityItem[]> {
    const steamId = await resolveSteamId(userId, rawSteamId)
    const url = `https://api.steampowered.com/IPlayerService/GetRecentlyPlayedGames/v0001/?steamid=${encodeURIComponent(steamId)}&count=15&format=json`
    const res = await providerFetch("steam", url, { userId })
    const data = (await res.json()) as SteamRecentGamesResponse
    const games = data?.response?.games ?? []

    return games.map((game) => {
        const appIdStr = String(game.appid)
        const title = game.name?.trim() || `Steam App ${appIdStr}`
        const imageUrl = `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appIdStr}/library_600x900.jpg`
        const minutes = typeof game.playtime_2weeks === "number" && Number.isFinite(game.playtime_2weeks)
            ? game.playtime_2weeks
            : 0
        const subtitle = minutes > 0
            ? `${(minutes / 60).toFixed(1)}h past 2 weeks`
            : "Recently played"
        const externalId = { provider: "steam", id: appIdStr }

        const mediaResult: SearchResult = {
            mediaType: "game",
            title,
            creator: null,
            year: null,
            description: null,
            source: "steam",
            sourceId: appIdStr,
            imageUrl,
            externalIds: [externalId],
        }

        return {
            id: `steam:${appIdStr}`,
            source: "steam" as const,
            mediaType: "game" as const,
            title,
            creator: null,
            year: null,
            imageUrl,
            externalId,
            activityAt: null,
            subtitle,
            alreadyLogged: false,
            mediaResult,
        }
    })
}

export async function fetchAniListRecent(username: string): Promise<ActivityItem[]> {
    const res = await providerFetch("anilist", "https://graphql.anilist.co", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            query: ANILIST_RECENT_QUERY,
            variables: { userName: username },
        }),
    })
    const data = (await res.json()) as AniListRecentResponse
    if (data?.errors && data.errors.length > 0 && !data?.data?.Page?.mediaList) {
        throw new AppError(data.errors[0]?.message ?? "AniList query failed", 502)
    }

    const entries = data?.data?.Page?.mediaList ?? []
    const items: ActivityItem[] = []

    for (const entry of entries) {
        const media = entry.media
        if (!media || typeof media.id !== "number") continue

        const kind: "anime" | "manga" = media.type === "MANGA" ? "manga" : "anime"
        const title = media.title?.english?.trim() || media.title?.romaji?.trim() || "Unknown title"
        const yearNum = media.seasonYear ?? media.startDate?.year ?? null
        const year = typeof yearNum === "number" && Number.isFinite(yearNum) ? String(yearNum) : null
        const imageUrl = media.coverImage?.large ?? null
        const idStr = `${kind}-${media.id}`
        const externalId = { provider: "anilist", id: idStr }
        const externalIds: Array<{ provider: string; id: string }> = [
            externalId,
            { provider: "anilist", id: String(media.id) },
        ]
        if (typeof media.idMal === "number") {
            externalIds.push({ provider: "mal", id: String(media.idMal) })
        }

        const mediaResult: SearchResult = {
            mediaType: kind,
            title,
            creator: null,
            year,
            description: null,
            source: "anilist",
            sourceId: idStr,
            imageUrl,
            externalIds,
        }

        items.push({
            id: `anilist:${idStr}`,
            source: "anilist",
            mediaType: kind,
            title,
            creator: null,
            year,
            imageUrl,
            externalId,
            activityAt: toIsoTimestamp(entry.updatedAt),
            subtitle: formatAniListSubtitle(kind, entry.progress, entry.status),
            alreadyLogged: false,
            mediaResult,
        })
    }

    return items
}

function isMissingSteamKeyError(err: unknown): boolean {
    if (err instanceof AppError && err.status === 404) {
        return /key/i.test(err.message)
    }
    return false
}

export async function getRecentActivity(userId: string): Promise<ActivityFeedResponse> {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { preferences: true },
    })
    const handles = readPreferences(user?.preferences).handles ?? {}

    const sources: Record<ActivitySource, ActivitySourceStatus> = {
        listenbrainz: { configured: Boolean(handles.listenbrainz), status: handles.listenbrainz ? "ok" : "unconfigured" },
        steam: { configured: Boolean(handles.steam), status: handles.steam ? "ok" : "unconfigured" },
        anilist: { configured: Boolean(handles.anilist), status: handles.anilist ? "ok" : "unconfigured" },
    }

    const tasks: Array<{ source: ActivitySource; promise: Promise<ActivityItem[]> }> = []
    if (handles.listenbrainz) {
        tasks.push({ source: "listenbrainz", promise: fetchListenBrainzRecent(handles.listenbrainz) })
    }
    if (handles.steam) {
        tasks.push({ source: "steam", promise: fetchSteamRecent(userId, handles.steam) })
    }
    if (handles.anilist) {
        tasks.push({ source: "anilist", promise: fetchAniListRecent(handles.anilist) })
    }

    if (tasks.length === 0) {
        return { items: [], sources }
    }

    const results = await Promise.allSettled(tasks.map((t) => t.promise))
    const combined: ActivityItem[] = []

    results.forEach((result, idx) => {
        const source = tasks[idx].source
        if (result.status === "fulfilled") {
            sources[source] = { configured: true, status: "ok" }
            combined.push(...result.value)
        } else {
            const err = result.reason
            if (source === "steam" && isMissingSteamKeyError(err)) {
                sources[source] = {
                    configured: true,
                    status: "missing_key",
                    error: "Add a Steam API key in Settings → API Keys",
                }
            } else {
                sources[source] = {
                    configured: true,
                    status: "error",
                    error: err instanceof Error ? err.message : "Failed to fetch activity",
                }
            }
        }
    })

    if (combined.length > 0) {
        const userLogs = await prisma.userLogs.findMany({
            where: { userId },
            select: {
                media: {
                    select: {
                        title: true,
                        provider: true,
                        providerId: true,
                        mediaType: { select: { name: true } },
                        externalIds: { select: { provider: true, externalId: true } },
                    },
                },
            },
        })

        const loggedExternalIds = new Set<string>()
        const loggedTitleKeys = new Set<string>()

        for (const row of userLogs) {
            const media = row.media
            if (!media) continue
            if (media.provider && media.providerId) {
                loggedExternalIds.add(`${media.provider.toLowerCase()}:${media.providerId}`)
            }
            for (const ext of media.externalIds ?? []) {
                loggedExternalIds.add(`${ext.provider.toLowerCase()}:${ext.externalId}`)
            }
            const typeName = media.mediaType?.name?.toLowerCase().trim()
            if (typeName && media.title) {
                loggedTitleKeys.add(`${typeName}:${normalizeKey(media.title)}`)
            }
        }

        for (const item of combined) {
            const candidateExternalIds = [
                ...(item.externalId ? [item.externalId] : []),
                ...(item.mediaResult.externalIds ?? []),
            ]
            const extMatch = candidateExternalIds.some((ext) =>
                loggedExternalIds.has(`${ext.provider.toLowerCase()}:${ext.id}`)
            )
            const titleMatch = loggedTitleKeys.has(`${item.mediaType}:${normalizeKey(item.title)}`)
            item.alreadyLogged = extMatch || titleMatch
        }
    }

    combined.sort((a, b) => {
        if (!a.activityAt && !b.activityAt) return 0
        if (!a.activityAt) return 1
        if (!b.activityAt) return -1
        return Date.parse(b.activityAt) - Date.parse(a.activityAt)
    })

    return { items: combined, sources }
}

export const activityFeedService = {
    fetchListenBrainzRecent,
    fetchSteamRecent,
    fetchAniListRecent,
    getRecentActivity,
}
