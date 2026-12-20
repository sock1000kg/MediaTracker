import prisma from "@/prismaClient.js"
import { fromLogStatus } from "@/db.js"
import { getQueue } from "@/queue/index.js"
import { findOrCreateCatalogMedia, type CreateImportedMediaInput } from "@/api/domain/media.js"
import { createLog, updateLog } from "@/repositories/logsRepository.js"
import { createEntry, updateEntry, findEntriesOfLog } from "@/repositories/logEntryRepository.js"
import { newestEntry, isOpenEntry, type EntryLike } from "@/services/logEntries.js"
import { tmdbSearchService } from "@/services/search/tmdbSearchService.js"
import { musicBrainzSearchService } from "@/services/search/musicBrainzSearchService.js"
import type { SearchResult } from "@/schemas/search/searchSchemas.js"
import { dayKey, toDayPrecision } from "@/utilities.js"

export type ChildCompletionResult = {
    created: number
    updated: number
    skipped: number
}

export type EntryDates = {
    startedAt?: Date | null
    finishedAt?: Date | null
}

function parseNumericId(raw: string | null | undefined): number | null {
    if (!raw) return null
    const cleaned = raw.trim().replace(/^tv:/, "")
    if (!/^\d+$/.test(cleaned)) return null
    const num = Number(cleaned)
    return Number.isInteger(num) && num > 0 ? num : null
}

function toCatalogMediaData(item: SearchResult): CreateImportedMediaInput["mediaData"] {
    const parsedYear = item.year != null && /^-?\d+$/.test(item.year.trim())
        ? Number(item.year.trim())
        : null
    return {
        title: item.title,
        creator: item.creator ?? null,
        creators: item.creators,
        genres: item.genres,
        year: parsedYear,
        source: item.source,
        sourceId: item.sourceId ?? null,
        description: item.description ?? null,
        details: item.details ?? null,
        subtype: item.subtype ?? null,
        releaseDate: item.releaseDate ?? null,
        imageUrl: item.imageUrl ?? null,
        ...(item.externalIds ? { externalIds: item.externalIds } : {}),
    }
}

/**
 * Enqueues a background `"children.complete"` job when a parent TV show or Music album
 * is marked `"completed"`. Best-effort: never throws so a queue hiccup won't fail the parent save.
 */
export async function enqueueChildCompletionIfEligible(
    userId: string,
    media: { id: string; subtype?: string | null },
    status: string | null | undefined,
    entryDates?: EntryDates
): Promise<{ id: string } | null> {
    if (status?.trim().toLowerCase() !== "completed") return null
    if (media.subtype !== "show" && media.subtype !== "album") return null

    try {
        return await getQueue().enqueue(
            "children.complete",
            {
                parentMediaId: media.id,
                startedAt: entryDates?.startedAt ? entryDates.startedAt.toISOString() : null,
                finishedAt: entryDates?.finishedAt ? entryDates.finishedAt.toISOString() : null,
            },
            { userId, attempts: 2, backoffMs: 2000 }
        )
    } catch (error) {
        console.warn("Failed to enqueue children.complete job:", error)
        return null
    }
}

/**
 * Enqueues a background `"children.complete"` job for a log's parent media when eligible,
 * using `explicitDates` if provided or falling back to the log's newest entry dates.
 */
export async function enqueueChildCompletionForLog(
    userId: string,
    log: {
        status?: string | null
        media?: { id: string; subtype?: string | null } | null
        entries?: EntryLike[]
    } | null | undefined,
    explicitDates?: EntryDates
): Promise<{ id: string } | null> {
    if (!log?.media) return null
    const dates = explicitDates ?? (() => {
        const latest = newestEntry(log.entries ?? [])
        return latest ? { startedAt: latest.startedAt, finishedAt: latest.finishedAt } : undefined
    })()
    return enqueueChildCompletionIfEligible(userId, log.media, log.status, dates)
}

/**
 * Best-effort fetches provider children (TMDB seasons / MusicBrainz tracks), upserts their
 * catalog `Media` rows under `parentMediaId`, and marks all unlogged / non-terminal child logs
 * as `"completed"` without overwriting already-`completed` or `dropped` children.
 */
export async function completeChildrenForParent(
    userId: string,
    parentMediaId: string,
    opts?: { startedAt?: Date | null; finishedAt?: Date | null; now?: Date }
): Promise<ChildCompletionResult> {
    const parent = await prisma.media.findUnique({
        where: { id: parentMediaId },
        include: { mediaType: true, externalIds: true },
    })

    if (!parent || (parent.subtype !== "show" && parent.subtype !== "album")) {
        return { created: 0, updated: 0, skipped: 0 }
    }

    // Step A — Fetch & upsert provider children (best-effort)
    if (parent.subtype === "show") {
        const tmdbExt = parent.externalIds.find((e) => e.provider === "tmdb")?.externalId
        const rawTmdbId = tmdbExt ?? (parent.provider === "tmdb" ? parent.providerId : null)
        const tmdbId = parseNumericId(rawTmdbId)

        if (tmdbId !== null) {
            try {
                const { seasons } = await tmdbSearchService.fetchTvSeasons(userId, tmdbId)
                for (const season of seasons) {
                    await findOrCreateCatalogMedia(
                        {
                            userId,
                            mediaTypeName: "tv",
                            mediaData: toCatalogMediaData(season),
                            parentMediaId: parent.id,
                        },
                        prisma
                    )
                }
            } catch (error) {
                console.warn(`Failed to fetch TMDB seasons for parent ${parent.id}:`, error)
            }
        }
    } else if (parent.subtype === "album") {
        const releaseGroupId = parent.provider === "musicbrainz" ? parent.providerId ?? undefined : undefined
        const mbid =
            parent.externalIds.find((e) => e.provider === "musicbrainz" && e.externalId !== releaseGroupId)?.externalId ??
            (releaseGroupId ? undefined : parent.externalIds.find((e) => e.provider === "musicbrainz")?.externalId)

        if (mbid || releaseGroupId || parent.title) {
            try {
                const { tracks } = await musicBrainzSearchService.fetchAlbumTracks(
                    parent.creator ?? "",
                    parent.title,
                    mbid,
                    releaseGroupId,
                    userId
                )
                for (const track of tracks) {
                    await findOrCreateCatalogMedia(
                        {
                            userId,
                            mediaTypeName: "music",
                            mediaData: toCatalogMediaData(track),
                            parentMediaId: parent.id,
                        },
                        prisma
                    )
                }
            } catch (error) {
                console.warn(`Failed to fetch MusicBrainz tracks for parent ${parent.id}:`, error)
            }
        }
    }

    // Step B — Collect all child Media rows for parent.id
    const children = await prisma.media.findMany({
        where: { parentId: parent.id },
        select: { id: true },
    })

    // Step C — Complete each child log (non-destructive, idempotent)
    const today = toDayPrecision(opts?.now ?? new Date())!
    let childStart = toDayPrecision(opts?.startedAt) ?? today
    const childEnd = toDayPrecision(opts?.finishedAt) ?? today
    if (dayKey(childEnd) < dayKey(childStart)) {
        childStart = childEnd
    }

    let created = 0
    let updated = 0
    let skipped = 0

    for (const child of children) {
        const outcome = await prisma.$transaction(async (tx) => {
            const existing = await tx.userLogs.findUnique({
                where: { userId_mediaId: { userId, mediaId: child.id } },
                select: { id: true, status: true },
            })

            if (!existing) {
                const log = await createLog(userId, child.id, "completed", null, null, tx)
                await createEntry(log.id, { startedAt: childStart, finishedAt: childEnd }, tx)
                return "created" as const
            }

            const curStatus = existing.status ? fromLogStatus(existing.status) : null
            if (curStatus === "completed" || curStatus === "dropped") {
                return "skipped" as const
            }

            await updateLog(existing.id, "completed", undefined, undefined, tx)
            const entries = await findEntriesOfLog(existing.id, tx)
            const newest = newestEntry(entries)

            if (newest && isOpenEntry(newest)) {
                const finishDate =
                    dayKey(childEnd) >= dayKey(newest.startedAt!)
                        ? childEnd
                        : dayKey(today) >= dayKey(newest.startedAt!)
                            ? today
                            : newest.startedAt!
                await updateEntry(newest.id, { finishedAt: finishDate }, tx)
            } else if (entries.length === 0) {
                await createEntry(existing.id, { startedAt: childStart, finishedAt: childEnd }, tx)
            }
            return "updated" as const
        })

        if (outcome === "created") created++
        else if (outcome === "updated") updated++
        else skipped++
    }

    return { created, updated, skipped }
}
