import { AppError } from "@/api/domain/error.js"
import type { ImportResult } from "@/api/domain/imports.js"
import { LIMITS } from "@/config/limits.js"
import type { Prisma } from "@/db.js"
import prisma from "@/prismaClient.js"
import { getUserApiKey as getRegistryUserApiKey } from "@/providers/auth.js"
import { providerFetch } from "@/providers/providerFetch.js"
import { findMediaTypeForUserOrGlobal } from "@/repositories/mediaTypeRepository.js"
import { gameDetailsSchema, type GameDetails } from "@/schemas/detailsSchemas.js"
import { toDayPrecision } from "@/utilities.js"
import { executeBatchImport, type BatchRowItem } from "./batchWrite.js"

const STEAM_API_BASE = "https://api.steampowered.com"
export const MAX_IMPORT_FAILURES = LIMITS.imports.maxFailures

export interface SteamOwnedGame {
    appid: number
    name?: string | null
    playtime_forever?: number | null
    rtime_last_played?: number | null
}

interface SteamResolveVanityResponse {
    response?: {
        success?: number
        steamid?: string
        message?: string
    }
}

interface SteamOwnedGamesResponse {
    response?: {
        game_count?: number
        games?: SteamOwnedGame[]
    }
}

export interface MappedSteamImportItem {
    appId: number
    mediaData: {
        title: string
        creator: string | null
        year: number | null
        source: "steam"
        sourceId: string
        imageUrl: string
        details: GameDetails
        externalIds: Array<{ provider: "steam"; id: string }>
    }
    logData: {
        status: "in progress" | "wishlist"
        rating: null
        notes: null
        loggedAt: Date | null
    }
    entry: {
        startedAt: Date
    } | null
}

export function extractSteamIdentifier(raw: string): { kind: "steamid64" | "vanity"; value: string } {
    const trimmed = raw.trim()
    if (/^\d{17}$/.test(trimmed)) {
        return { kind: "steamid64", value: trimmed }
    }
    const profileMatch = /steamcommunity\.com\/profiles\/(\d{17})/i.exec(trimmed)
    if (profileMatch) {
        return { kind: "steamid64", value: profileMatch[1] }
    }
    const vanityMatch = /steamcommunity\.com\/id\/([^/?#]+)/i.exec(trimmed)
    if (vanityMatch) {
        return { kind: "vanity", value: vanityMatch[1] }
    }
    return { kind: "vanity", value: trimmed }
}

export async function resolveSteamId(userId: string, rawInput: string, apiKey?: string): Promise<string> {
    const identifier = extractSteamIdentifier(rawInput)
    if (identifier.kind === "steamid64") {
        return identifier.value
    }

    const resolvedKey = apiKey ?? (await getRegistryUserApiKey("steam", userId))
    const url = `${STEAM_API_BASE}/ISteamUser/ResolveVanityURL/v0001/?vanityurl=${encodeURIComponent(identifier.value)}`
    const res = await providerFetch("steam", url, { apiKey: resolvedKey })
    const data = (await res.json()) as SteamResolveVanityResponse

    if (data?.response?.success === 1 && typeof data.response.steamid === "string" && data.response.steamid) {
        return data.response.steamid
    }

    throw new AppError("Steam user not found", 404)
}

export async function fetchSteamOwnedGames(userId: string, steamId: string, apiKey?: string): Promise<SteamOwnedGame[]> {
    const resolvedKey = apiKey ?? (await getRegistryUserApiKey("steam", userId))
    const url = `${STEAM_API_BASE}/IPlayerService/GetOwnedGames/v0001/?steamid=${encodeURIComponent(steamId)}&include_appinfo=1&include_played_free_games=1&format=json`
    const res = await providerFetch("steam", url, { apiKey: resolvedKey })
    const data = (await res.json()) as SteamOwnedGamesResponse

    const games = data?.response?.games
    if (!Array.isArray(games) || games.length === 0) {
        throw new AppError(
            "No Steam games found. Make sure your Steam Game Details privacy is set to Public.",
            404
        )
    }

    return games
}

export function mapSteamGameToImportItem(
    game: SteamOwnedGame,
    includeUnplayed: boolean
): MappedSteamImportItem | null {
    const playtimeMin = typeof game.playtime_forever === "number" && Number.isFinite(game.playtime_forever)
        ? game.playtime_forever
        : 0

    if (!includeUnplayed && playtimeMin <= 0) {
        return null
    }

    const isPlayed = playtimeMin > 0
    const avgPlaytimeHours = isPlayed ? Math.round((playtimeMin / 60) * 10) / 10 : null
    const startedAt = isPlayed && typeof game.rtime_last_played === "number" && game.rtime_last_played > 0
        ? toDayPrecision(new Date(game.rtime_last_played * 1000))
        : null
    const appIdStr = String(game.appid)

    const details = gameDetailsSchema.parse({
        avgPlaytimeHours,
    })

    return {
        appId: game.appid,
        mediaData: {
            title: game.name?.trim() || `Steam App ${appIdStr}`,
            creator: null,
            year: null,
            source: "steam",
            sourceId: appIdStr,
            imageUrl: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${game.appid}/library_600x900.jpg`,
            details,
            externalIds: [{ provider: "steam", id: appIdStr }],
        },
        logData: {
            status: isPlayed ? "in progress" : "wishlist",
            rating: null,
            notes: null,
            loggedAt: startedAt,
        },
        entry: startedAt ? { startedAt } : null,
    }
}

function toBatchRowItem(item: MappedSteamImportItem, rowNum: number): BatchRowItem {
    return {
        rowNum,
        title: item.mediaData.title,
        externalIds: item.mediaData.externalIds,
        mediaData: {
            title: item.mediaData.title,
            creator: item.mediaData.creator,
            year: item.mediaData.year,
            source: item.mediaData.source,
            sourceId: item.mediaData.sourceId,
            description: null,
            imageUrl: item.mediaData.imageUrl,
            details: item.mediaData.details as unknown as Prisma.InputJsonValue,
        },
        logData: {
            ...item.logData,
            tags: [],
        },
        entries: item.entry ? [item.entry] : undefined,
    }
}

export async function runSteamImport(
    userId: string,
    steamIdInput: string,
    includeUnplayed: boolean,
    onProgress?: (pct: number) => Promise<void>
): Promise<ImportResult> {
    const apiKey = await getRegistryUserApiKey("steam", userId)
    const steamId = await resolveSteamId(userId, steamIdInput, apiKey)
    const ownedGames = await fetchSteamOwnedGames(userId, steamId, apiKey)

    const items: BatchRowItem[] = ownedGames
        .map((game) => mapSteamGameToImportItem(game, includeUnplayed))
        .filter((item): item is MappedSteamImportItem => item !== null)
        .map((item, idx) => toBatchRowItem(item, idx + 1))

    if (items.length === 0) {
        await onProgress?.(100)
        return {
            imported: 0,
            updated: 0,
            skipped: 0,
            failures: [],
        }
    }

    const systemUser = await prisma.user.findUniqueOrThrow({
        where: { username: "system" },
        select: { id: true },
    })
    const gameMediaType = await findMediaTypeForUserOrGlobal("game", userId, prisma)
    if (!gameMediaType) throw new AppError("System config missing", 500)

    const result = await executeBatchImport({
        userId,
        systemUserId: systemUser.id,
        mediaTypeId: gameMediaType.id,
        items,
        computeGapFill: () => null,
        onProgress: onProgress
            ? (processed, total) => onProgress(Math.floor((processed / total) * 100))
            : undefined,
    })

    if (result.failures.length > MAX_IMPORT_FAILURES) {
        result.failuresTruncated = result.failures.length - MAX_IMPORT_FAILURES
        result.failures = result.failures.slice(0, MAX_IMPORT_FAILURES)
    } else {
        result.failuresTruncated = 0
    }

    return result
}
