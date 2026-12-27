import { AppError } from "@/api/domain/error.js"
import type { ImportResult } from "@/api/domain/imports.js"
import { LIMITS } from "@/config/limits.js"
import type { Prisma } from "@/db.js"
import prisma from "@/prismaClient.js"
import { providerFetch } from "@/providers/providerFetch.js"
import { findMediaTypeForUserOrGlobal } from "@/repositories/mediaTypeRepository.js"
import {
    animeDetailsSchema,
    mangaDetailsSchema,
    type AnimeDetails,
    type MangaDetails,
} from "@/schemas/detailsSchemas.js"
import { sanitizeNotes } from "@/utilities.js"
import type { CreatorInput } from "@/services/genreService.js"
import { collectAlternateTitles } from "@/services/altTitleService.js"
import { executeBatchImport, type BatchRowItem } from "./batchWrite.js"

const ANILIST_ENDPOINT = "https://graphql.anilist.co"
export const MAX_IMPORT_FAILURES = LIMITS.imports.maxFailures

export type AniListCollectionType = "ANIME" | "MANGA"
export type AniListKind = "anime" | "manga"

export interface AniListFuzzyDate {
    year?: number | null
    month?: number | null
    day?: number | null
}

export interface AniListMediaNode {
    id: number
    idMal?: number | null
    title?: {
        romaji?: string | null
        english?: string | null
        native?: string | null
    } | null
    synonyms?: (string | null)[] | null
    coverImage?: {
        extraLarge?: string | null
        large?: string | null
    } | null
    description?: string | null
    genres?: (string | null)[] | null
    format?: string | null
    episodes?: number | null
    duration?: number | null
    chapters?: number | null
    volumes?: number | null
    averageScore?: number | null
    seasonYear?: number | null
    startDate?: AniListFuzzyDate | null
    studios?: {
        nodes?: ({ name?: string | null } | null)[] | null
    } | null
    staff?: {
        edges?: ({
            role?: string | null
            node?: {
                name?: {
                    full?: string | null
                } | null
            } | null
        } | null)[] | null
    } | null
}

export interface AniListListEntry {
    status?: string | null
    score?: number | null
    progress?: number | null
    progressVolumes?: number | null
    notes?: string | null
    startedAt?: AniListFuzzyDate | null
    completedAt?: AniListFuzzyDate | null
    media: AniListMediaNode
}

interface AniListGraphQLResponse {
    data?: {
        MediaListCollection?: {
            lists?: ({
                entries?: (AniListListEntry | null)[] | null
            } | null)[] | null
        } | null
    } | null
    errors?: Array<{ message?: string; status?: number }> | null
}

const ANILIST_COLLECTION_QUERY = `
query ($userName: String, $type: MediaType) {
  MediaListCollection(userName: $userName, type: $type) {
    lists {
      entries {
        status
        score(format: POINT_100)
        progress
        progressVolumes
        notes
        startedAt {
          year
          month
          day
        }
        completedAt {
          year
          month
          day
        }
        media {
          id
          idMal
          title {
            romaji
            english
            native
          }
          synonyms
          coverImage {
            extraLarge
            large
          }
          description(asHtml: false)
          genres
          format
          episodes
          duration
          chapters
          volumes
          averageScore
          seasonYear
          startDate {
            year
            month
            day
          }
          studios(isMain: true) {
            nodes {
              name
            }
          }
          staff(perPage: 5) {
            edges {
              role
              node {
                name {
                  full
                }
              }
            }
          }
        }
      }
    }
  }
}
`

export interface MappedAniListImportItem {
    kind: AniListKind
    mediaId: number
    idMal: number | null
    mediaData: {
        title: string
        originalTitle: string | null
        altTitles?: Array<{ title: string; kind: "alternate" }>
        creator: string | null
        creators?: CreatorInput[]
        genres: string[]
        year: number | null
        source: "anilist"
        sourceId: string
        description: string | null
        imageUrl: string | null
        details: AnimeDetails | MangaDetails
        externalIds: Array<{ provider: "anilist"; id: string }>
    }
    logData: {
        status: "completed" | "in progress" | "wishlist" | "dropped"
        rating: number | null
        notes: string | null
        loggedAt: Date | null
    }
    entry: {
        startedAt: Date | null
        finishedAt: Date | null
        progressEpisodes: number | null
        progressChapters: number | null
        progressVolumes: number | null
    } | null
}

function fuzzyDateToDay(date?: AniListFuzzyDate | null): Date | null {
    if (!date || typeof date.year !== "number" || !Number.isInteger(date.year) || date.year <= 0) {
        return null
    }
    const rawMonth = typeof date.month === "number" && Number.isInteger(date.month) ? date.month : 1
    const rawDay = typeof date.day === "number" && Number.isInteger(date.day) ? date.day : 1
    const month = rawMonth >= 1 && rawMonth <= 12 ? rawMonth : 1
    const day = rawDay >= 1 && rawDay <= 31 ? rawDay : 1
    return new Date(Date.UTC(date.year, month - 1, day, 12))
}

function mapAniListStatus(status?: string | null): "completed" | "in progress" | "wishlist" | "dropped" {
    switch ((status ?? "").toUpperCase()) {
        case "COMPLETED":
            return "completed"
        case "CURRENT":
        case "REPEATING":
        case "PAUSED":
            return "in progress"
        case "PLANNING":
            return "wishlist"
        case "DROPPED":
            return "dropped"
        default:
            return "wishlist"
    }
}

function isMangaCreatorRole(role?: string | null): boolean {
    if (!role) return false
    const lower = role.toLowerCase()
    return lower.includes("story") || lower.includes("art") || lower.includes("author")
}

export function mapAniListEntryToImportItem(
    entry: AniListListEntry,
    kind: AniListKind
): MappedAniListImportItem {
    const media = entry.media
    const title =
        media.title?.english?.trim() ||
        media.title?.romaji?.trim() ||
        media.title?.native?.trim() ||
        "Unknown title"
    const nativeTitle = media.title?.native?.trim() || null
    const romajiTitle = media.title?.romaji?.trim() || null
    const originalTitle = nativeTitle && nativeTitle !== title ? nativeTitle : null

    const primaryAlt = collectAlternateTitles([romajiTitle], {
        exclude: [title, originalTitle],
    })
    const synonymAlts = collectAlternateTitles(media.synonyms ?? [], {
        exclude: [title, originalTitle, ...primaryAlt.map((a) => a.title)],
        max: 10,
    })
    const altTitles = [...primaryAlt, ...synonymAlts]

    const rating =
        typeof entry.score === "number" && Number.isFinite(entry.score) && entry.score > 0
            ? Math.min(100, Math.max(0, Math.round(entry.score)))
            : null

    let startedAt = fuzzyDateToDay(entry.startedAt)
    const finishedAt = fuzzyDateToDay(entry.completedAt)
    if (startedAt && finishedAt && finishedAt.getTime() < startedAt.getTime()) {
        startedAt = finishedAt
    }

    const progressEpisodes =
        kind === "anime" && typeof entry.progress === "number" && entry.progress > 0
            ? Math.floor(entry.progress)
            : null
    const progressChapters =
        kind === "manga" && typeof entry.progress === "number" && entry.progress > 0
            ? Math.floor(entry.progress)
            : null
    const progressVolumes =
        kind === "manga" && typeof entry.progressVolumes === "number" && entry.progressVolumes > 0
            ? Math.floor(entry.progressVolumes)
            : null

    const hasEntryData =
        startedAt !== null ||
        finishedAt !== null ||
        progressEpisodes !== null ||
        progressChapters !== null ||
        progressVolumes !== null

    let creatorNames: string[] = []
    if (kind === "anime") {
        creatorNames = (media.studios?.nodes ?? [])
            .map((node) => node?.name?.trim())
            .filter((name): name is string => Boolean(name))
    } else {
        const edges = media.staff?.edges ?? []
        const preferred = edges.filter((edge) => isMangaCreatorRole(edge?.role))
        const sourceEdges = preferred.length > 0 ? preferred : edges
        creatorNames = sourceEdges
            .map((edge) => edge?.node?.name?.full?.trim())
            .filter((name): name is string => Boolean(name))
    }
    const uniqueCreators = Array.from(new Set(creatorNames))
    const creator = uniqueCreators.length > 0 ? uniqueCreators.join(", ") : null

    const genres = Array.from(
        new Set(
            (media.genres ?? [])
                .map((g) => g?.trim())
                .filter((g): g is string => Boolean(g))
        )
    )

    const year =
        typeof media.seasonYear === "number" && Number.isInteger(media.seasonYear) && media.seasonYear > 0
            ? media.seasonYear
            : typeof media.startDate?.year === "number" && Number.isInteger(media.startDate.year) && media.startDate.year > 0
                ? media.startDate.year
                : null

    const averageScore =
        typeof media.averageScore === "number" && Number.isFinite(media.averageScore)
            ? media.averageScore
            : null

    const details =
        kind === "anime"
            ? animeDetailsSchema.parse({
                format: media.format ?? null,
                episodeCount:
                    typeof media.episodes === "number" && Number.isInteger(media.episodes) && media.episodes >= 0
                        ? media.episodes
                        : null,
                durationSec:
                    typeof media.duration === "number" && Number.isFinite(media.duration) && media.duration > 0
                        ? Math.round(media.duration * 60)
                        : null,
                score: averageScore,
                scoreScale: averageScore != null ? "anilist_100" : null,
            })
            : mangaDetailsSchema.parse({
                format: media.format ?? null,
                chapterCount:
                    typeof media.chapters === "number" && Number.isInteger(media.chapters) && media.chapters >= 0
                        ? media.chapters
                        : null,
                volumeCount:
                    typeof media.volumes === "number" && Number.isInteger(media.volumes) && media.volumes >= 0
                        ? media.volumes
                        : null,
                score: averageScore,
                scoreScale: averageScore != null ? "anilist_100" : null,
            })

    const externalId = String(media.id)

    return {
        kind,
        mediaId: media.id,
        idMal: typeof media.idMal === "number" ? media.idMal : null,
        mediaData: {
            title,
            originalTitle,
            ...(altTitles.length > 0 ? { altTitles } : {}),
            creator,
            ...(uniqueCreators.length > 0
                ? { creators: uniqueCreators.map((name) => ({ name })) }
                : {}),
            genres,
            year,
            source: "anilist",
            sourceId: externalId,
            description: media.description ? media.description.trim() : null,
            imageUrl: media.coverImage?.extraLarge || media.coverImage?.large || null,
            details,
            externalIds: [{ provider: "anilist", id: externalId }],
        },
        logData: {
            status: mapAniListStatus(entry.status),
            rating,
            notes: sanitizeNotes(entry.notes),
            loggedAt: finishedAt ?? startedAt ?? null,
        },
        entry: hasEntryData
            ? {
                startedAt,
                finishedAt,
                progressEpisodes,
                progressChapters,
                progressVolumes,
            }
            : null,
    }
}

export async function fetchAniListCollection(
    username: string,
    type: AniListCollectionType
): Promise<AniListListEntry[]> {
    const res = await providerFetch("anilist", ANILIST_ENDPOINT, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
        },
        body: JSON.stringify({
            query: ANILIST_COLLECTION_QUERY,
            variables: { userName: username, type },
        }),
        allow404: true,
    })

    if (res.status === 404) {
        throw new AppError("AniList user not found or profile is private", 404)
    }

    const body = (await res.json()) as AniListGraphQLResponse

    if (Array.isArray(body.errors) && body.errors.length > 0) {
        const notFound = body.errors.some((err) => {
            const msg = (err.message ?? "").toLowerCase()
            return err.status === 404 || msg.includes("user not found") || msg.includes("private")
        })
        if (notFound) {
            throw new AppError("AniList user not found or profile is private", 404)
        }
        throw new AppError(body.errors[0]?.message || "AniList returned an error", 502)
    }

    const lists = body.data?.MediaListCollection?.lists ?? []
    const seen = new Set<number>()
    const deduped: AniListListEntry[] = []

    for (const list of lists) {
        for (const entry of list?.entries ?? []) {
            if (!entry || !entry.media || typeof entry.media.id !== "number") continue
            if (seen.has(entry.media.id)) continue
            seen.add(entry.media.id)
            deduped.push(entry)
        }
    }

    return deduped
}

function toBatchRowItem(item: MappedAniListImportItem, rowNum: number): BatchRowItem {
    return {
        rowNum,
        kind: item.kind,
        title: item.mediaData.title,
        originalTitle: item.mediaData.originalTitle,
        altTitles: item.mediaData.altTitles,
        genres: item.mediaData.genres,
        creators: item.mediaData.creators ?? null,
        idMal: item.idMal,
        externalIds: item.mediaData.externalIds,
        mediaData: {
            title: item.mediaData.title,
            creator: item.mediaData.creator,
            year: item.mediaData.year,
            source: item.mediaData.source,
            sourceId: item.mediaData.sourceId,
            description: item.mediaData.description,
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

export async function runAniListImport(
    userId: string,
    username: string,
    onProgress?: (pct: number) => Promise<void>
): Promise<ImportResult> {
    const [animeEntries, mangaEntries] = await Promise.all([
        fetchAniListCollection(username, "ANIME"),
        fetchAniListCollection(username, "MANGA"),
    ])

    const animeItems = animeEntries.map((entry, idx) =>
        toBatchRowItem(mapAniListEntryToImportItem(entry, "anime"), idx + 1)
    )
    const mangaItems = mangaEntries.map((entry, idx) =>
        toBatchRowItem(mapAniListEntryToImportItem(entry, "manga"), animeItems.length + idx + 1)
    )

    let result: ImportResult = {
        imported: 0,
        updated: 0,
        skipped: 0,
        failures: [],
    }

    const total = animeItems.length + mangaItems.length
    if (total === 0) {
        await onProgress?.(100)
        return result
    }

    const systemUser = await prisma.user.findUniqueOrThrow({
        where: { username: "system" },
        select: { id: true },
    })

    let lastPct = -1
    const reportCombinedProgress = async (processed: number) => {
        if (!onProgress) return
        const pct = Math.floor((processed / total) * 100)
        if (pct !== lastPct) {
            lastPct = pct
            await onProgress(pct)
        }
    }

    if (animeItems.length > 0) {
        const animeMediaType = await findMediaTypeForUserOrGlobal("anime", userId, prisma)
        if (!animeMediaType) throw new AppError("System config missing", 500)
        result = await executeBatchImport({
            userId,
            systemUserId: systemUser.id,
            mediaTypeId: animeMediaType.id,
            items: animeItems,
            computeGapFill: () => null,
            onProgress: (processed) => reportCombinedProgress(processed),
            initialResults: result,
        })
    }

    if (mangaItems.length > 0) {
        const mangaMediaType = await findMediaTypeForUserOrGlobal("manga", userId, prisma)
        if (!mangaMediaType) throw new AppError("System config missing", 500)
        result = await executeBatchImport({
            userId,
            systemUserId: systemUser.id,
            mediaTypeId: mangaMediaType.id,
            items: mangaItems,
            computeGapFill: () => null,
            onProgress: (processed) => reportCombinedProgress(animeItems.length + processed),
            initialResults: result,
        })
    }

    if (result.failures.length > MAX_IMPORT_FAILURES) {
        result.failuresTruncated = result.failures.length - MAX_IMPORT_FAILURES
        result.failures = result.failures.slice(0, MAX_IMPORT_FAILURES)
    } else {
        result.failuresTruncated = 0
    }

    return result
}
