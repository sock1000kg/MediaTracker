import { AppError } from "@/api/domain/error.js"
import prisma from "@/prismaClient.js"
import { providerFetch } from "@/providers/providerFetch.js"
import { findMediaByExternalIds, type ExternalIdKey } from "@/repositories/mediaRepository.js"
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
    matchedLogId?: string | null
    initialPlaytimeMinutes?: number | null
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
    playtime_forever?: number | null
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

interface ListenTrackEntry {
    title: string
    creator: string | null
    recordingMbid: string | null
    count: number
    latestAt: number
}

interface LabelCount {
    value: string
    count: number
    latestAt: number
}

interface ListenGroup {
    releaseNameCounts: Map<string, LabelCount>
    creatorCounts: Map<string, LabelCount>
    releaseGroupMbid: string | null
    caaReleaseMbid: string | null
    count: number
    latestAt: number
    tracks: Map<string, ListenTrackEntry>
}

function recordLabelCount(map: Map<string, LabelCount>, value: string | null, at: number): void {
    if (!value) return
    const key = normalizeKey(value)
    const existing = map.get(key)
    if (existing) {
        existing.count += 1
        if (at > existing.latestAt) {
            existing.latestAt = at
            existing.value = value
        }
    } else {
        map.set(key, { value, count: 1, latestAt: at })
    }
}

function pickMajorityLabel(map: Map<string, LabelCount>): string | null {
    let best: LabelCount | null = null
    for (const entry of map.values()) {
        if (
            !best ||
            entry.count > best.count ||
            (entry.count === best.count && entry.latestAt > best.latestAt)
        ) {
            best = entry
        }
    }
    return best?.value ?? null
}

function groupListenBrainzListens(listens: ListenBrainzListen[]): ListenGroup[] {
    const groups = new Map<string, ListenGroup>()

    for (const listen of listens) {
        const meta = listen.track_metadata
        if (!meta) continue

        const artist = meta.artist_name?.trim() || null
        const releaseName = meta.release_name?.trim() || null
        const trackName = meta.track_name?.trim() || null
        if (!releaseName && !trackName) continue

        const mapping = meta.mbid_mapping
        const addInfo = meta.additional_info
        const releaseGroupMbid = mapping?.release_group_mbid?.trim() || addInfo?.release_group_mbid?.trim() || null
        const releaseMbid = mapping?.release_mbid?.trim() || addInfo?.release_mbid?.trim() || null
        const caaReleaseMbid = mapping?.caa_release_mbid?.trim() || null
        const recordingMbid = mapping?.recording_mbid?.trim() || addInfo?.recording_mbid?.trim() || null

        const groupKey = releaseName
            ? (releaseGroupMbid ?? releaseMbid ?? `album:${normalizeKey(releaseName)}::${normalizeKey(artist ?? "")}`)
            : (recordingMbid ?? `track:${normalizeKey(trackName!)}::${normalizeKey(artist ?? "")}`)

        const listenedAt = typeof listen.listened_at === "number" && Number.isFinite(listen.listened_at)
            ? listen.listened_at
            : 0

        let group = groups.get(groupKey)
        if (!group) {
            group = {
                releaseNameCounts: new Map(),
                creatorCounts: new Map(),
                releaseGroupMbid,
                caaReleaseMbid,
                count: 1,
                latestAt: listenedAt,
                tracks: new Map(),
            }
            groups.set(groupKey, group)
        } else {
            group.count += 1
            if (listenedAt > group.latestAt) group.latestAt = listenedAt
            if (!group.releaseGroupMbid && releaseGroupMbid) group.releaseGroupMbid = releaseGroupMbid
            if (!group.caaReleaseMbid && caaReleaseMbid) group.caaReleaseMbid = caaReleaseMbid
        }

        recordLabelCount(group.releaseNameCounts, releaseName, listenedAt)
        recordLabelCount(group.creatorCounts, artist, listenedAt)

        if (trackName) {
            const trackKey = recordingMbid ?? normalizeKey(trackName)
            const existingTrack = group.tracks.get(trackKey)
            if (existingTrack) {
                existingTrack.count += 1
                if (listenedAt > existingTrack.latestAt) existingTrack.latestAt = listenedAt
                if (!existingTrack.recordingMbid && recordingMbid) existingTrack.recordingMbid = recordingMbid
                if (!existingTrack.creator && artist) existingTrack.creator = artist
            } else {
                group.tracks.set(trackKey, {
                    title: trackName,
                    creator: artist,
                    recordingMbid,
                    count: 1,
                    latestAt: listenedAt,
                })
            }
        }
    }

    return Array.from(groups.values())
        .sort((a, b) => b.latestAt - a.latestAt)
        .slice(0, 15)
}

function listenGroupToActivityItem(g: ListenGroup): ActivityItem {
    const imageUrl = g.releaseGroupMbid
        ? `https://coverartarchive.org/release-group/${g.releaseGroupMbid}/front-250`
        : g.caaReleaseMbid
            ? `https://coverartarchive.org/release/${g.caaReleaseMbid}/front-250`
            : null

    const releaseName = pickMajorityLabel(g.releaseNameCounts)
    const isAlbum = Boolean(releaseName) && g.tracks.size >= 2
    const singleTrack = isAlbum ? undefined : g.tracks.values().next().value
    const subtype: "album" | "track" = isAlbum ? "album" : "track"
    const title = isAlbum ? releaseName! : (singleTrack?.title ?? releaseName!)
    const creator = isAlbum ? pickMajorityLabel(g.creatorCounts) : (singleTrack?.creator ?? pickMajorityLabel(g.creatorCounts))
    const mbid = isAlbum ? g.releaseGroupMbid : (singleTrack?.recordingMbid ?? null)
    const listenLabel = `${g.count} listen${g.count === 1 ? "" : "s"}`
    const subtitle = isAlbum ? `${g.tracks.size} tracks · ${listenLabel}` : listenLabel

    const idSuffix = mbid ?? (slugify(`${title}-${creator ?? ""}`) || "unknown")
    const externalId = mbid ? { provider: "musicbrainz", id: mbid } : null
    const mediaResult: SearchResult = {
        mediaType: "music",
        subtype,
        title,
        creator,
        year: null,
        description: null,
        source: "musicbrainz",
        sourceId: mbid ?? "",
        imageUrl,
        ...(externalId ? { externalIds: [externalId] } : {}),
    }

    return {
        id: `lb:${idSuffix}`,
        source: "listenbrainz" as const,
        mediaType: "music" as const,
        subtype,
        title,
        creator,
        year: null,
        imageUrl,
        externalId,
        activityAt: toIsoTimestamp(g.latestAt),
        subtitle,
        alreadyLogged: false,
        matchedLogId: null,
        mediaResult,
    }
}

export async function fetchListenBrainzRecent(username: string): Promise<ActivityItem[]> {
    const url = `https://api.listenbrainz.org/1/user/${encodeURIComponent(username)}/listens?count=50`
    const res = await providerFetch("listenbrainz", url)
    const data = (await res.json()) as ListenBrainzResponse
    return groupListenBrainzListens(data?.payload?.listens ?? []).map(listenGroupToActivityItem)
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
        const totalMinutes =
            typeof game.playtime_forever === "number" && Number.isFinite(game.playtime_forever) && game.playtime_forever > 0
                ? Math.round(game.playtime_forever)
                : null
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
            matchedLogId: null,
            initialPlaytimeMinutes: totalMinutes,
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
            matchedLogId: null,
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
                id: true,
                media: {
                    select: {
                        title: true,
                        imageUrl: true,
                        subtype: true,
                        provider: true,
                        providerId: true,
                        mediaType: { select: { name: true } },
                        externalIds: { select: { provider: true, externalId: true } },
                    },
                },
            },
        })

        type LoggedMediaMatch = { logId: string; title: string; imageUrl: string | null }
        const loggedExternalIds = new Map<string, LoggedMediaMatch>()
        const loggedTitleKeys = new Map<string, LoggedMediaMatch>()

        for (const row of userLogs) {
            const media = row.media
            if (!media) continue
            const matchInfo: LoggedMediaMatch = {
                logId: row.id,
                title: media.title,
                imageUrl: media.imageUrl ?? null,
            }
            if (media.provider && media.providerId) {
                const key = `${media.provider.toLowerCase()}:${media.providerId}`
                if (!loggedExternalIds.has(key)) loggedExternalIds.set(key, matchInfo)
            }
            for (const ext of media.externalIds ?? []) {
                const key = `${ext.provider.toLowerCase()}:${ext.externalId}`
                if (!loggedExternalIds.has(key)) loggedExternalIds.set(key, matchInfo)
            }
            const typeName = media.mediaType?.name?.toLowerCase().trim()
            if (typeName && media.title) {
                const key = `${typeName}:${media.subtype ?? ""}:${normalizeKey(media.title)}`
                if (!loggedTitleKeys.has(key)) loggedTitleKeys.set(key, matchInfo)
            }
        }

        for (const item of combined) {
            const candidateExternalIds = [
                ...(item.externalId ? [item.externalId] : []),
                ...(item.mediaResult.externalIds ?? []),
            ]
            let matched: LoggedMediaMatch | undefined
            for (const ext of candidateExternalIds) {
                const found = loggedExternalIds.get(`${ext.provider.toLowerCase()}:${ext.id}`)
                if (found) {
                    matched = found
                    break
                }
            }
            if (!matched) {
                matched = loggedTitleKeys.get(`${item.mediaType}:${item.subtype ?? ""}:${normalizeKey(item.title)}`)
            }
            item.matchedLogId = matched?.logId ?? null
            item.alreadyLogged = Boolean(matched)
            if (matched) {
                item.title = matched.title || item.title
                item.imageUrl = matched.imageUrl ?? item.imageUrl
            }
        }

        // Enrich unlogged items from shared catalog rows (e.g. a Steam appId already linked to a RAWG match by another user)
        const unloggedItems = combined.filter((item) => !item.alreadyLogged)
        if (unloggedItems.length > 0) {
            const unloggedKeys: ExternalIdKey[] = []
            for (const item of unloggedItems) {
                if (item.externalId) {
                    unloggedKeys.push({ provider: item.externalId.provider, externalId: item.externalId.id })
                }
                for (const ext of item.mediaResult.externalIds ?? []) {
                    unloggedKeys.push({ provider: ext.provider, externalId: ext.id })
                }
            }
            if (unloggedKeys.length > 0) {
                const catalogByKey = await findMediaByExternalIds(unloggedKeys, prisma)
                for (const item of unloggedItems) {
                    const candidateExternalIds = [
                        ...(item.externalId ? [item.externalId] : []),
                        ...(item.mediaResult.externalIds ?? []),
                    ]
                    for (const ext of candidateExternalIds) {
                        const catalogMedia = catalogByKey.get(`${ext.provider.toLowerCase()}:${ext.id}`)
                        if (catalogMedia) {
                            item.title = catalogMedia.title || item.title
                            item.imageUrl = catalogMedia.imageUrl ?? item.imageUrl
                            break
                        }
                    }
                }
            }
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
