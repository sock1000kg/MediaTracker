import { Prisma, Media, IdSource, toIdSource, toLogStatus } from "@/db.js"
import { mergeMediaDetails, normalizeMediaDetailsInput } from "@/repositories/mediaRepository.js"
import { tagKey, normalizeTagName, sanitizeNotes, sanitizeStatus } from "@/utilities.js"
import { LIMITS } from "@/config/limits.js"
import { planEntries, EntryPlan, ImportEntry } from "./entryPlan.js"
import { attachBatchMediaRelations } from "./batchMediaRelations.js"
import type { BatchRowItem, GapFillResult } from "./batchWrite.js"

export interface ChunkRow {
    item: BatchRowItem
    action: "new_media_and_log" | "existing_media_new_log" | "gap_fill" | "skipped"
    mediaId?: string
    logId?: string
    gapFill?: GapFillResult
    entryPlan?: EntryPlan
}

export interface ChunkWriteContext {
    userId: string
    systemUserId: string
    mediaTypeId: string
    mediaTypeName: string
    mediaBySourceKey: Map<string, Media>
}

function getRowProvider(m: BatchRowItem["mediaData"]): IdSource | null {
    return toIdSource(m.provider ?? m.source)
}

function getRowProviderId(m: BatchRowItem["mediaData"]): string | null {
    return m.providerId ?? m.sourceId ?? null
}

function entryRow(logId: string, entry: ImportEntry) {
    return {
        logId,
        startedAt: entry.startedAt ?? null,
        finishedAt: entry.finishedAt ?? null,
        name: entry.name ?? null,
        note: entry.note ?? null,
        edition: entry.edition ? (entry.edition as Prisma.InputJsonValue) : Prisma.JsonNull,
        progressEpisodes: entry.progressEpisodes ?? null,
        progressChapters: entry.progressChapters ?? null,
        progressVolumes: entry.progressVolumes ?? null,
        playtimeMinutes: entry.playtimeMinutes ?? null,
    }
}

/** Bulk-inserts new Media rows, reselects their IDs, and attaches all media relations. */
export async function insertChunkNewMedia(
    chunkRowsNeedingMedia: ChunkRow[],
    ctx: ChunkWriteContext,
    tx: Prisma.TransactionClient
): Promise<void> {
    if (chunkRowsNeedingMedia.length === 0) return

    const originalTitleByRow = new Map<ChunkRow, string | null>()
    await tx.media.createMany({
        data: chunkRowsNeedingMedia.map(r => {
            const prov = getRowProvider(r.item.mediaData)
            const provId = getRowProviderId(r.item.mediaData)
            const releaseDateInput = r.item.releaseDate ?? r.item.mediaData.releaseDate ?? null
            const normalized = normalizeMediaDetailsInput({
                details: (r.item.mediaData.details ?? null) as Prisma.JsonValue | null,
                subtype: r.item.subtype ?? null,
                originalTitle: r.item.originalTitle ?? null,
                releaseDate: releaseDateInput ? new Date(releaseDateInput) : null,
                provider: prov,
                providerId: provId,
                mediaTypeName: ctx.mediaTypeName,
            })
            originalTitleByRow.set(r, normalized.originalTitle)
            const now = new Date()
            const autoSynced = Boolean(prov && prov !== "goodreads" && prov !== "mal" && prov !== "letterboxd")
            return {
                title: r.item.mediaData.title,
                creator: r.item.mediaData.creator ?? null,
                subtype: normalized.subtype,
                releaseDate: normalized.releaseDate,
                year: r.item.mediaData.year ?? null,
                provider: prov,
                providerId: provId,
                description: r.item.mediaData.description ?? null,
                imageUrl: r.item.mediaData.imageUrl ?? null,
                details: (normalized.validatedDetails ?? Prisma.JsonNull) as Prisma.InputJsonValue,
                syncedAt: r.item.mediaData.syncedAt ? new Date(r.item.mediaData.syncedAt) : autoSynced ? now : null,
                syncCheckedAt: r.item.mediaData.syncCheckedAt ? new Date(r.item.mediaData.syncCheckedAt) : autoSynced ? now : null,
                userId: ctx.systemUserId,
                mediaTypeId: ctx.mediaTypeId,
            }
        }),
        skipDuplicates: true,
    })

    const queryPairs = chunkRowsNeedingMedia
        .map(r => {
            const prov = getRowProvider(r.item.mediaData)
            const provId = getRowProviderId(r.item.mediaData)
            return prov && provId ? { provider: prov, providerId: provId } : null
        })
        .filter((p): p is { provider: IdSource; providerId: string } => Boolean(p))

    const reselected = queryPairs.length > 0 ? await tx.media.findMany({ where: { OR: queryPairs } }) : []
    const reselectedMap = new Map<string, Media>()
    for (const m of reselected) {
        if (m.provider && m.providerId) {
            reselectedMap.set(`${m.provider}:${m.providerId}`, m)
            ctx.mediaBySourceKey.set(`${m.provider}:${m.providerId}`, m)
        }
    }
    for (const r of chunkRowsNeedingMedia) {
        const prov = getRowProvider(r.item.mediaData)
        const provId = getRowProviderId(r.item.mediaData)
        if (prov && provId) {
            const m = reselectedMap.get(`${prov}:${provId}`)
            if (m) r.mediaId = m.id
        }
    }

    const nullSourceIdRows = chunkRowsNeedingMedia.filter(r => !getRowProviderId(r.item.mediaData))
    if (nullSourceIdRows.length > 0) {
        const providers = Array.from(
            new Set(nullSourceIdRows.map(r => getRowProvider(r.item.mediaData)).filter((p): p is IdSource => Boolean(p)))
        )
        const reselectedNull = await tx.media.findMany({
            where: {
                userId: ctx.systemUserId,
                mediaTypeId: ctx.mediaTypeId,
                ...(providers.length > 0 ? { provider: { in: providers } } : {}),
                title: { in: Array.from(new Set(nullSourceIdRows.map(r => r.item.mediaData.title))) },
            },
        })
        for (const r of nullSourceIdRows) {
            const prov = getRowProvider(r.item.mediaData)
            const m = reselectedNull.find(
                sm => sm.title === r.item.mediaData.title &&
                    sm.year === (r.item.mediaData.year ?? null) &&
                    sm.provider === prov
            )
            if (m) r.mediaId = m.id
        }
    }

    await attachBatchMediaRelations(chunkRowsNeedingMedia, originalTitleByRow, ctx.mediaTypeName, tx)
}

/** Bulk-inserts new UserLogs and their initial LogEntry rows for a chunk. */
export async function insertChunkNewLogs(
    validRowsNeedingLog: readonly ChunkRow[],
    userId: string,
    tx: Prisma.TransactionClient
): Promise<number> {
    if (validRowsNeedingLog.length === 0) return 0

    await tx.userLogs.createMany({
        data: validRowsNeedingLog.map(r => ({
            userId,
            mediaId: r.mediaId!,
            status: toLogStatus(sanitizeStatus(r.item.logData.status)),
            rating: r.item.logData.rating,
            notes: sanitizeNotes(r.item.logData.notes),
            logged_at: r.item.logData.loggedAt ?? new Date(),
        })),
        skipDuplicates: true,
    })

    const reselectedLogs = await tx.userLogs.findMany({
        where: { userId, mediaId: { in: validRowsNeedingLog.map(r => r.mediaId!) } },
        select: { id: true, mediaId: true },
    })
    const logMap = new Map(reselectedLogs.map(l => [l.mediaId, l.id]))
    for (const r of validRowsNeedingLog) {
        const lid = logMap.get(r.mediaId!)
        if (lid) r.logId = lid
    }

    // A new log's entries; skipDuplicates made it a no-op for a log that already existed, so only plan for logs with none
    const logsWithEntries = new Set(
        (await tx.logEntry.findMany({
            where: { logId: { in: Array.from(logMap.values()) } },
            select: { logId: true },
        })).map(e => e.logId)
    )

    const newEntryRows: ReturnType<typeof entryRow>[] = []
    for (const r of validRowsNeedingLog) {
        if (!r.logId || logsWithEntries.has(r.logId)) continue
        const plan = planEntries([], r.item.entries ?? [], LIMITS.logs.maxEntriesPerLog)
        r.entryPlan = plan
        for (const e of plan.creates) newEntryRows.push(entryRow(r.logId, e))
    }

    if (newEntryRows.length > 0) {
        await tx.logEntry.createMany({ data: newEntryRows })
    }
    return newEntryRows.length
}

/** Applies gap-fill updates (UserLogs fields, Media.details patch, and LogEntry updates/creates) for a chunk. */
export async function applyChunkGapFills(
    chunkGapFills: readonly ChunkRow[],
    tx: Prisma.TransactionClient
): Promise<number> {
    let entriesAdded = 0
    for (const r of chunkGapFills) {
        if (!r.logId) continue
        if (r.gapFill?.logUpdates && Object.keys(r.gapFill.logUpdates).length > 0) {
            const { status: _rawStatus, ...restLogUpdates } = r.gapFill.logUpdates
            await tx.userLogs.update({
                where: { id: r.logId },
                data: {
                    ...restLogUpdates,
                    ...("status" in r.gapFill.logUpdates
                        ? { status: toLogStatus(sanitizeStatus(r.gapFill.logUpdates.status)) }
                        : {}),
                    ...(typeof r.gapFill.logUpdates.notes === "string"
                        ? { notes: sanitizeNotes(r.gapFill.logUpdates.notes) }
                        : {}),
                },
            })
        }
        if (r.mediaId && r.gapFill?.mediaPatch && Object.keys(r.gapFill.mediaPatch).length > 0) {
            await mergeMediaDetails(r.mediaId, r.gapFill.mediaPatch, tx)
        }
        if (r.entryPlan) {
            for (const u of r.entryPlan.updates) {
                const { edition, ...rest } = u.data
                await tx.logEntry.update({
                    where: { id: u.id },
                    data: { ...rest, ...(edition ? { edition: edition as Prisma.InputJsonValue } : {}) },
                })
            }
            if (r.entryPlan.creates.length > 0) {
                await tx.logEntry.createMany({ data: r.entryPlan.creates.map(e => entryRow(r.logId!, e)) })
                entriesAdded += r.entryPlan.creates.length
            }
        }
    }
    return entriesAdded
}

/** Bulk-creates Tag and LogTag rows for newly created and gap-filled logs in a chunk. */
export async function attachChunkLogTags(
    validRowsNeedingLog: readonly ChunkRow[],
    chunkGapFills: readonly ChunkRow[],
    userId: string,
    tx: Prisma.TransactionClient
): Promise<void> {
    const chunkRowsWithTags: { logId: string; tags: string[] }[] = []
    for (const r of validRowsNeedingLog) {
        if (r.logId && r.item.logData.tags.length > 0) {
            chunkRowsWithTags.push({ logId: r.logId, tags: r.item.logData.tags })
        }
    }
    for (const r of chunkGapFills) {
        if (r.logId && r.gapFill?.newTags && r.gapFill.newTags.length > 0) {
            chunkRowsWithTags.push({ logId: r.logId, tags: r.gapFill.newTags })
        }
    }
    if (chunkRowsWithTags.length === 0) return

    const distinctTagNames = Array.from(
        new Set(chunkRowsWithTags.flatMap(r => r.tags).map(t => normalizeTagName(t) ?? t.trim()).filter(Boolean))
    )
    if (distinctTagNames.length === 0) return

    await tx.tag.createMany({
        data: distinctTagNames.map(name => ({ userId, name, nameKey: tagKey(name) })),
        skipDuplicates: true,
    })

    const reselectedTags = await tx.tag.findMany({
        where: { userId, nameKey: { in: distinctTagNames.map(t => tagKey(t)) } },
    })
    const tagIdByKey = new Map(reselectedTags.map(t => [t.nameKey, t.id]))

    const logTagPairs: { logId: string; tagId: string }[] = []
    for (const r of chunkRowsWithTags) {
        for (const tName of r.tags) {
            const norm = normalizeTagName(tName) ?? tName.trim()
            const tid = tagIdByKey.get(tagKey(norm))
            if (tid) logTagPairs.push({ logId: r.logId, tagId: tid })
        }
    }

    if (logTagPairs.length > 0) {
        await tx.logTag.createMany({ data: logTagPairs, skipDuplicates: true })
    }
}
