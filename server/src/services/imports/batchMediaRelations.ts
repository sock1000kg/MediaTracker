import { Prisma, IdSource, toIdSource } from "@/db.js"
import {
    isJunkGenre,
    maxGenresForType,
    genreNameKey,
    creatorNameKey,
    defaultRoleForType,
    CreatorInput,
} from "@/services/genreService.js"
import { combineAltTitles, normalizeAltTitles } from "@/services/altTitleService.js"
import type { BatchRowItem } from "./batchWrite.js"

export interface BatchMediaRow {
    mediaId?: string
    item: BatchRowItem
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

/** Bulk-inserts MediaExternalId rows for newly created media in a chunk. */
export async function insertBatchExternalIds(
    createdRows: readonly BatchMediaRow[],
    tx: Prisma.TransactionClient
): Promise<void> {
    const extIdData: { mediaId: string; provider: IdSource; externalId: string }[] = []
    for (const r of createdRows) {
        if (!r.mediaId) continue
        const prov = getBatchProvider(r.item.mediaData)
        const provId = getBatchProviderId(r.item.mediaData)
        if (prov && provId) {
            extIdData.push({ mediaId: r.mediaId, provider: prov, externalId: provId })
        }
        if (r.item.externalIds) {
            for (const x of r.item.externalIds) {
                const p = toIdSource(x.provider)
                if (p && x.id) extIdData.push({ mediaId: r.mediaId, provider: p, externalId: x.id })
            }
        }
        if (typeof r.item.idMal === "number") {
            extIdData.push({ mediaId: r.mediaId, provider: "mal", externalId: String(r.item.idMal) })
        }
    }
    if (extIdData.length > 0) {
        await tx.mediaExternalId.createMany({ data: extIdData, skipDuplicates: true })
    }
}

/** Bulk-inserts MediaAltTitle rows for newly created media in a chunk. */
export async function insertBatchAltTitles<T extends BatchMediaRow>(
    createdRows: readonly T[],
    originalTitleByRow: ReadonlyMap<T, string | null>,
    tx: Prisma.TransactionClient
): Promise<void> {
    const altTitleRows: {
        mediaId: string
        title: string
        titleKey: string
        kind: "original" | "alternate"
        language: string | null
    }[] = []
    for (const r of createdRows) {
        if (!r.mediaId) continue
        const inputs = combineAltTitles(originalTitleByRow.get(r), r.item.altTitles)
        for (const entry of normalizeAltTitles(r.item.mediaData.title, inputs)) {
            altTitleRows.push({
                mediaId: r.mediaId,
                title: entry.title,
                titleKey: entry.titleKey,
                kind: entry.kind,
                language: entry.language,
            })
        }
    }
    if (altTitleRows.length > 0) {
        await tx.mediaAltTitle.createMany({ data: altTitleRows, skipDuplicates: true })
    }
}

/** Bulk-inserts Genre and MediaGenre rows for newly created media in a chunk. */
export async function insertBatchGenres(
    createdRows: readonly BatchMediaRow[],
    mediaTypeName: string,
    tx: Prisma.TransactionClient
): Promise<void> {
    const genreRowsToInsert: { name: string; nameKey: string }[] = []
    const mediaGenreLinks: { mediaId: string; nameKey: string; position: number }[] = []
    const genreSeen = new Set<string>()
    const cap = maxGenresForType(mediaTypeName)

    for (const r of createdRows) {
        if (!r.mediaId) continue
        const cleanCats: { name: string; nameKey: string }[] = []
        const rowSeen = new Set<string>()
        for (const raw of r.item.genres ?? []) {
            if (typeof raw !== "string") continue
            const name = raw.trim()
            if (!name || isJunkGenre(name, mediaTypeName)) continue
            const key = genreNameKey(name)
            if (rowSeen.has(key)) continue
            rowSeen.add(key)
            cleanCats.push({ name, nameKey: key })
            if (!genreSeen.has(key)) {
                genreSeen.add(key)
                genreRowsToInsert.push({ name, nameKey: key })
            }
            if (cleanCats.length === cap) break
        }
        for (let pos = 0; pos < cleanCats.length; pos++) {
            mediaGenreLinks.push({ mediaId: r.mediaId, nameKey: cleanCats[pos].nameKey, position: pos })
        }
    }

    if (genreRowsToInsert.length > 0) {
        await tx.genre.createMany({ data: genreRowsToInsert, skipDuplicates: true })
    }
    if (mediaGenreLinks.length === 0) return

    const uniqueKeys = Array.from(new Set(mediaGenreLinks.map(l => l.nameKey)))
    const dbGenres = await tx.genre.findMany({
        where: { nameKey: { in: uniqueKeys } },
        select: { id: true, nameKey: true },
    })
    const genreIdMap = new Map(dbGenres.map(g => [g.nameKey, g.id]))
    const mediaGenreData = mediaGenreLinks
        .filter(l => genreIdMap.has(l.nameKey))
        .map(l => ({ mediaId: l.mediaId, genreId: genreIdMap.get(l.nameKey)!, position: l.position }))
    if (mediaGenreData.length > 0) {
        await tx.mediaGenre.createMany({ data: mediaGenreData, skipDuplicates: true })
    }
}

/** Bulk-inserts Creator and MediaCreator rows for newly created media in a chunk. */
export async function insertBatchCreators(
    createdRows: readonly BatchMediaRow[],
    mediaTypeName: string,
    tx: Prisma.TransactionClient
): Promise<void> {
    const creatorRowsToInsert: { name: string; nameKey: string }[] = []
    const mediaCreatorLinks: { mediaId: string; nameKey: string; role: string; position: number }[] = []
    const creatorSeen = new Set<string>()
    const defaultRole = defaultRoleForType(mediaTypeName)

    for (const r of createdRows) {
        if (!r.mediaId) continue
        let candidateCreators: CreatorInput[] = []
        if (r.item.creators && r.item.creators.length > 0) {
            candidateCreators = r.item.creators
        } else if (r.item.mediaData.creator && r.item.mediaData.creator.trim()) {
            if (mediaTypeName?.toLowerCase() === "music") {
                candidateCreators = [{ name: r.item.mediaData.creator.trim(), role: "artist" }]
            } else {
                candidateCreators = r.item.mediaData.creator
                    .split(", ")
                    .map(s => s.trim())
                    .filter(Boolean)
                    .map(name => ({ name, role: defaultRole }))
            }
        }

        const cleanCreators: { name: string; nameKey: string; role: string }[] = []
        const rowSeen = new Set<string>()
        for (const c of candidateCreators) {
            const name = c.name?.trim()
            if (!name) continue
            const role = c.role?.trim() || defaultRole
            const nameKey = creatorNameKey(name)
            const pairKey = `${nameKey}:${role}`
            if (rowSeen.has(pairKey)) continue
            rowSeen.add(pairKey)
            cleanCreators.push({ name, nameKey, role })
            if (!creatorSeen.has(nameKey)) {
                creatorSeen.add(nameKey)
                creatorRowsToInsert.push({ name, nameKey })
            }
        }

        for (let pos = 0; pos < cleanCreators.length; pos++) {
            mediaCreatorLinks.push({
                mediaId: r.mediaId,
                nameKey: cleanCreators[pos].nameKey,
                role: cleanCreators[pos].role,
                position: pos,
            })
        }
    }

    if (creatorRowsToInsert.length > 0) {
        await tx.creator.createMany({ data: creatorRowsToInsert, skipDuplicates: true })
    }
    if (mediaCreatorLinks.length === 0) return

    const uniqueKeys = Array.from(new Set(mediaCreatorLinks.map(l => l.nameKey)))
    const dbCreators = await tx.creator.findMany({
        where: { nameKey: { in: uniqueKeys } },
        select: { id: true, nameKey: true },
    })
    const creatorIdMap = new Map(dbCreators.map(c => [c.nameKey, c.id]))
    const mediaCreatorData = mediaCreatorLinks
        .filter(l => creatorIdMap.has(l.nameKey))
        .map(l => ({
            mediaId: l.mediaId,
            creatorId: creatorIdMap.get(l.nameKey)!,
            role: l.role,
            position: l.position,
        }))
    if (mediaCreatorData.length > 0) {
        await tx.mediaCreator.createMany({ data: mediaCreatorData, skipDuplicates: true })
    }
}

/** Attaches all bulk media relations for newly created media rows within a chunk transaction. */
export async function attachBatchMediaRelations<T extends BatchMediaRow>(
    createdRows: readonly T[],
    originalTitleByRow: ReadonlyMap<T, string | null>,
    mediaTypeName: string,
    tx: Prisma.TransactionClient
): Promise<void> {
    await insertBatchExternalIds(createdRows, tx)
    await insertBatchAltTitles(createdRows, originalTitleByRow, tx)
    await insertBatchGenres(createdRows, mediaTypeName, tx)
    await insertBatchCreators(createdRows, mediaTypeName, tx)
}

/** Attaches external IDs to existing system-owned media referenced in a chunk. */
export async function attachExistingSystemMediaExternalIds(
    chunk: readonly (BatchMediaRow & { action: string })[],
    systemUserId: string,
    tx: Prisma.TransactionClient
): Promise<void> {
    const existingMediaExtIds: { mediaId: string; provider: IdSource; externalId: string }[] = []
    for (const r of chunk) {
        if (r.action !== "new_media_and_log" && r.mediaId && r.item.externalIds) {
            for (const x of r.item.externalIds) {
                const p = toIdSource(x.provider)
                if (p && x.id) existingMediaExtIds.push({ mediaId: r.mediaId, provider: p, externalId: x.id })
            }
        }
    }
    if (existingMediaExtIds.length === 0) return

    const systemMediaRows = await tx.media.findMany({
        where: {
            id: { in: Array.from(new Set(existingMediaExtIds.map(e => e.mediaId))) },
            userId: systemUserId,
        },
        select: { id: true },
    })
    const systemMediaIdSet = new Set(systemMediaRows.map(m => m.id))
    const filtered = existingMediaExtIds.filter(e => systemMediaIdSet.has(e.mediaId))
    if (filtered.length > 0) {
        await tx.mediaExternalId.createMany({ data: filtered, skipDuplicates: true })
    }
}
