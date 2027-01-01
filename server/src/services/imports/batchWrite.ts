import prisma from "@/prismaClient.js"
import { Prisma, Media, UserLogs, IdSource, toIdSource } from "@/db.js"
import { findMediaByExternalIds, ExternalIdKey } from "@/repositories/mediaRepository.js"
import { ImportResult } from "@/api/domain/imports.js"
import { LIMITS } from "@/config/limits.js"
import { planEntries, ImportEntry, PoolEntry } from "./entryPlan.js"
import type { CreatorInput } from "@/services/genreService.js"
import type { AltTitleInput } from "@/services/altTitleService.js"
import { attachExistingSystemMediaExternalIds } from "./batchMediaRelations.js"
import {
    ChunkRow,
    ChunkWriteContext,
    insertChunkNewMedia,
    insertChunkNewLogs,
    applyChunkGapFills,
    attachChunkLogTags,
} from "./batchChunkWrite.js"

export const BATCH_CHUNK_SIZE = 200

export type ImportProgressCallback = (processed: number, total: number) => Promise<void> | void

/**
 * Wraps a progress callback so it only fires when the integer percent changes
 * (plus once at 100%). With total 0 it reports 100 straight away via `start()`.
 * `report(processed)` is called after each row.
 */
export function makeProgressReporter(total: number, report: ImportProgressCallback) {
    let lastPct = -1
    const emit = async (processed: number) => {
        const pct = total <= 0 ? 100 : Math.floor((processed / total) * 100)
        if (pct === lastPct) return
        lastPct = pct
        await report(processed, total)
    }
    return {
        /** Call once before the first row: reports immediately when there is nothing to process. */
        start: async () => { if (total <= 0) await emit(0) },
        row: (processed: number) => emit(processed),
    }
}

export function defaultFindExistingMediaMatch(
    item: BatchRowItem,
    bySourceKey: Map<string, Media>,
    byIdMal?: Map<number, Media>
): Media | null {
    if (item.externalIds) {
        for (const ext of item.externalIds) {
            const m = bySourceKey.get(`${ext.provider.toLowerCase()}:${ext.id}`)
            if (m) return m
        }
    }
    const prov = item.mediaData.provider ?? item.mediaData.source
    const provId = item.mediaData.providerId ?? item.mediaData.sourceId
    if (prov && provId) {
        const m = bySourceKey.get(`${prov.toLowerCase()}:${provId}`)
        if (m) return m
    }
    if (!provId && prov && item.mediaData.title) {
        const key = `null-source:${prov.toLowerCase()}:${item.mediaData.title.toLowerCase()}:${item.mediaData.year ?? ""}`
        const m = bySourceKey.get(key)
        if (m) return m
    }
    if (typeof item.idMal === "number") {
        return (
            (item.kind ? bySourceKey.get(`mal:${item.kind}-${item.idMal}`) : undefined) ??
            bySourceKey.get(`mal:${item.idMal}`) ??
            byIdMal?.get(item.idMal) ??
            null
        )
    }
    return null
}

export function normalizeBatchProvider(p: string | null | undefined): IdSource | null {
    return toIdSource(p)
}

export function getBatchProvider(m: BatchRowItem["mediaData"]): IdSource | null {
    return normalizeBatchProvider(m.provider ?? m.source)
}

export function getBatchProviderId(m: BatchRowItem["mediaData"]): string | null {
    return m.providerId ?? m.sourceId ?? null
}

export interface BatchRowItem {
    rowNum: number
    title: string
    mediaData: {
        title: string
        creator: string | null
        year: number | null
        provider?: IdSource | string | null
        providerId?: string | null
        source?: string
        sourceId?: string | null
        description: string | null
        imageUrl: string | null
        details?: Prisma.InputJsonValue | null
        subtype?: string | null
        releaseDate?: Date | null
        syncedAt?: Date | string | null
        syncCheckedAt?: Date | string | null
    }
    logData: {
        status: string | null
        rating: number | null
        notes: string | null
        loggedAt: Date | null
        tags: string[]
    }
    /** The dated experiences this row brings; matched against the log's existing entries (see planEntries). */
    entries?: ImportEntry[]
    idMal?: number | null
    externalIds?: { provider: string; id: string }[]
    kind?: string | null
    subtype?: string | null
    releaseDate?: Date | null
    originalTitle?: string | null
    altTitles?: AltTitleInput[]
    genres?: string[] | null
    creators?: CreatorInput[] | null
}

export interface GapFillResult {
    logUpdates?: {
        rating?: number | null
        notes?: string | null
        status?: string | null
    }
    mediaPatch?: Record<string, Prisma.InputJsonValue | null>
    newTags?: string[]
}

export type GapFillComputer = (
    media: Media,
    log: UserLogs,
    item: BatchRowItem,
    existingTags: Set<string>
) => GapFillResult | null

export interface ExecuteBatchImportOptions {
    userId: string
    systemUserId: string
    mediaTypeId: string
    items: BatchRowItem[]
    findExistingMediaMatch?: (
        item: BatchRowItem,
        bySourceKey: Map<string, Media>,
        byIdMal: Map<number, Media>
    ) => Media | null
    computeGapFill: GapFillComputer
    onProgress?: ImportProgressCallback
    initialResults?: ImportResult
    resolvedRows?: Map<number, { mediaId: string; logId: string }>
}

interface PreloadedBatchData {
    mediaBySourceKey: Map<string, Media>
    mediaByIdMal: Map<number, Media>
    logByMediaId: Map<string, UserLogs>
    entriesByLogId: Map<string, PoolEntry[]>
    tagsByLogId: Map<string, Set<string>>
}

async function preloadExistingMedia(
    items: readonly BatchRowItem[],
    userId: string,
    mediaTypeId: string
): Promise<PreloadedBatchData> {
    const externalKeys: ExternalIdKey[] = []
    for (const it of items) {
        const prov = getBatchProvider(it.mediaData)
        const provId = getBatchProviderId(it.mediaData)
        if (prov && provId) {
            externalKeys.push({ provider: prov, externalId: provId })
        }
        if (it.externalIds) {
            for (const x of it.externalIds) {
                if (x.provider && x.id) {
                    externalKeys.push({ provider: x.provider, externalId: x.id })
                }
            }
        }
        if (typeof it.idMal === "number") {
            externalKeys.push({ provider: "mal", externalId: String(it.idMal) })
            externalKeys.push({ provider: "mal", externalId: `anime-${it.idMal}` })
            externalKeys.push({ provider: "mal", externalId: `manga-${it.idMal}` })
        }
    }

    const mediaByExternalKey = await findMediaByExternalIds(externalKeys, prisma)
    const mediaBySourceKey = new Map<string, Media>()
    const mediaByIdMal = new Map<number, Media>()
    const allFoundMedia: Media[] = []

    for (const [key, m] of mediaByExternalKey.entries()) {
        mediaBySourceKey.set(key, m)
        if (key.startsWith("mal:")) {
            const malId = Number(key.slice(4))
            if (Number.isFinite(malId)) mediaByIdMal.set(malId, m)
        }
        allFoundMedia.push(m)
    }

    const nullSourceItems = items.filter(it => !getBatchProviderId(it.mediaData) && it.mediaData.title)
    if (nullSourceItems.length > 0) {
        const providers = Array.from(
            new Set(nullSourceItems.map(it => getBatchProvider(it.mediaData)).filter((p): p is IdSource => Boolean(p)))
        )
        const foundNullSource = await prisma.media.findMany({
            where: {
                mediaTypeId,
                ...(providers.length > 0 ? { provider: { in: providers } } : {}),
                title: { in: Array.from(new Set(nullSourceItems.map(it => it.mediaData.title))) },
            },
        })
        for (const m of foundNullSource) {
            const key = `null-source:${(m.provider ?? "").toLowerCase()}:${m.title.toLowerCase()}:${m.year ?? ""}`
            mediaBySourceKey.set(key, m)
            allFoundMedia.push(m)
        }
    }

    const foundMediaIds = Array.from(new Set(allFoundMedia.map(m => m.id)))
    const existingLogs = await prisma.userLogs.findMany({
        where: { userId, mediaId: { in: foundMediaIds } },
    })
    const logByMediaId = new Map(existingLogs.map(l => [l.mediaId, l]))

    const existingLogIds = existingLogs.map(l => l.id)
    const existingEntries = await prisma.logEntry.findMany({
        where: { logId: { in: existingLogIds } },
    })
    const entriesByLogId = new Map<string, PoolEntry[]>()
    for (const e of existingEntries) {
        const list = entriesByLogId.get(e.logId) ?? []
        list.push(e as PoolEntry)
        entriesByLogId.set(e.logId, list)
    }

    const existingLogTags = await prisma.logTag.findMany({
        where: { logId: { in: existingLogIds } },
        include: { tag: true },
    })
    const tagsByLogId = new Map<string, Set<string>>()
    for (const lt of existingLogTags) {
        let set = tagsByLogId.get(lt.logId)
        if (!set) {
            set = new Set()
            tagsByLogId.set(lt.logId, set)
        }
        set.add(lt.tag.nameKey)
    }

    return { mediaBySourceKey, mediaByIdMal, logByMediaId, entriesByLogId, tagsByLogId }
}

function classifyBatchRows(
    items: readonly BatchRowItem[],
    preloaded: PreloadedBatchData,
    findExistingMediaMatch: NonNullable<ExecuteBatchImportOptions["findExistingMediaMatch"]>,
    computeGapFill: GapFillComputer
): ChunkRow[] {
    const { mediaBySourceKey, mediaByIdMal, logByMediaId, entriesByLogId, tagsByLogId } = preloaded
    const classifiedRows: ChunkRow[] = []

    for (const item of items) {
        const matchedMedia = findExistingMediaMatch(item, mediaBySourceKey, mediaByIdMal)
        if (!matchedMedia) {
            classifiedRows.push({ item, action: "new_media_and_log" })
            // Mark a dummy media in map to link any duplicate row later in this import
            const prov = getBatchProvider(item.mediaData)
            const provId = getBatchProviderId(item.mediaData)
            if (prov && provId) {
                mediaBySourceKey.set(`${prov}:${provId}`, {
                    id: "__pending__",
                    provider: prov,
                    providerId: provId,
                } as unknown as Media)
            } else if (prov && !provId) {
                const key = `null-source:${prov}:${item.mediaData.title.toLowerCase()}:${item.mediaData.year ?? ""}`
                mediaBySourceKey.set(key, {
                    id: "__pending__",
                    provider: prov,
                    providerId: null,
                } as unknown as Media)
            }
            if (typeof item.idMal === "number") {
                mediaByIdMal.set(item.idMal, {
                    id: "__pending__",
                    provider: prov,
                    providerId: provId,
                } as unknown as Media)
            }
            continue
        }

        if (matchedMedia.id === "__pending__") {
            classifiedRows.push({ item, action: "skipped" })
            continue
        }

        const matchedLog = logByMediaId.get(matchedMedia.id)
        if (!matchedLog) {
            classifiedRows.push({ item, action: "existing_media_new_log", mediaId: matchedMedia.id })
            continue
        }

        const currentTags = tagsByLogId.get(matchedLog.id) ?? new Set<string>()
        const gapFill = computeGapFill(matchedMedia, matchedLog, item, currentTags)
        const pool = entriesByLogId.get(matchedLog.id) ?? []
        entriesByLogId.set(matchedLog.id, pool)
        const entryPlan = planEntries(pool, item.entries ?? [], LIMITS.logs.maxEntriesPerLog - pool.length)
        if (gapFill || entryPlan.creates.length > 0 || entryPlan.updates.length > 0) {
            classifiedRows.push({
                item,
                action: "gap_fill",
                mediaId: matchedMedia.id,
                logId: matchedLog.id,
                gapFill: gapFill ?? {},
                entryPlan,
            })
        } else {
            classifiedRows.push({
                item,
                action: "skipped",
                mediaId: matchedMedia.id,
                logId: matchedLog.id,
            })
        }
    }

    return classifiedRows
}

async function writeChunkInTransaction(
    chunk: ChunkRow[],
    ctx: ChunkWriteContext,
    tx: Prisma.TransactionClient
): Promise<{ imported: number; updated: number; entriesAdded: number }> {
    const chunkRowsNeedingMedia = chunk.filter(r => r.action === "new_media_and_log")
    const chunkRowsNeedingLog = chunk.filter(r => r.action === "new_media_and_log" || r.action === "existing_media_new_log")
    const chunkGapFills = chunk.filter(r => r.action === "gap_fill")

    await insertChunkNewMedia(chunkRowsNeedingMedia, ctx, tx)
    await attachExistingSystemMediaExternalIds(chunk, ctx.systemUserId, tx)

    const validRowsNeedingLog = chunkRowsNeedingLog.filter(r => r.mediaId)
    let entriesAdded = await insertChunkNewLogs(validRowsNeedingLog, ctx.userId, tx)
    entriesAdded += await applyChunkGapFills(chunkGapFills, tx)
    await attachChunkLogTags(validRowsNeedingLog, chunkGapFills, ctx.userId, tx)

    return { imported: validRowsNeedingLog.length, updated: chunkGapFills.length, entriesAdded }
}

function recordChunkFailure(chunk: readonly ChunkRow[], error: unknown, results: ImportResult): void {
    const reason = error instanceof Error ? error.message : "Chunk transaction failed"
    for (const r of chunk) {
        results.failures.push({ row: r.item.rowNum, title: r.item.title, reason })
    }
}

export async function executeBatchImport(options: ExecuteBatchImportOptions): Promise<ImportResult> {
    const {
        userId,
        systemUserId,
        mediaTypeId,
        items,
        findExistingMediaMatch = defaultFindExistingMediaMatch,
        computeGapFill,
        onProgress,
        initialResults,
        resolvedRows,
    } = options

    const results: ImportResult = initialResults ?? {
        imported: 0,
        updated: 0,
        skipped: 0,
        failures: [],
    }
    if (items.length === 0) return results

    const preloaded = await preloadExistingMedia(items, userId, mediaTypeId)
    const classifiedRows = classifyBatchRows(items, preloaded, findExistingMediaMatch, computeGapFill)

    const targetMediaType = await prisma.mediaType.findUnique({ where: { id: mediaTypeId } })
    const chunkCtx: ChunkWriteContext = {
        userId,
        systemUserId,
        mediaTypeId,
        mediaTypeName: targetMediaType?.name ?? "book",
        mediaBySourceKey: preloaded.mediaBySourceKey,
    }

    const progress = makeProgressReporter(items.length, onProgress ?? (() => undefined))
    await progress.start()

    let processedCount = 0
    for (let i = 0; i < classifiedRows.length; i += BATCH_CHUNK_SIZE) {
        const chunk = classifiedRows.slice(i, i + BATCH_CHUNK_SIZE)
        const chunkSkippedCount = chunk.filter(r => r.action === "skipped").length

        try {
            const tally = await prisma.$transaction((tx) => writeChunkInTransaction(chunk, chunkCtx, tx))
            results.imported += tally.imported
            results.updated += tally.updated
            results.entriesAdded = (results.entriesAdded ?? 0) + tally.entriesAdded
            results.skipped += chunkSkippedCount
            if (resolvedRows) {
                for (const r of chunk) {
                    if (r.mediaId && r.logId) {
                        resolvedRows.set(r.item.rowNum, { mediaId: r.mediaId, logId: r.logId })
                    }
                }
            }
        } catch (error: unknown) {
            recordChunkFailure(chunk, error, results)
        }

        processedCount += chunk.length
        await progress.row(processedCount)
    }

    return results
}
