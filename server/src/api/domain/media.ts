// domain/media/mediaFactory.ts
import { DbClient, Prisma, toIdSource } from "@/db.js"
import { AppError } from "@/api/domain/error.js"

import { findUserByUsername } from "@/repositories/authRepository.js"
import {
    findMediaByProviderId,
    createMediaRecord,
    findMediaByExternalIds,
    attachExternalIdsToMedia,
    mergeMediaDetails,
    setMediaCreatorIfNull,
    setMediaDescriptionIfNull,
    ExternalIdKey,
} from "@/repositories/mediaRepository.js"
import prisma from "@/prismaClient.js"
import { MEDIA_INCLUDE, formatMedia } from "@/repositories/mediaFormat.js"
import { setMediaGenres, setMediaCreators, CreatorInput } from "@/services/genreService.js"
import { addMediaAltTitles, combineAltTitles, AltTitleInput } from "@/services/altTitleService.js"
import { enrichTmdbOnLog, TmdbEnrichment } from "@/services/search/tmdbSearchService.js"
import { enrichRawgOnLog, RawgEnrichment } from "@/services/search/rawgSearchService.js"
import { enrichMusicOnLog, MusicMediaData, MusicParent } from "@/services/search/musicBrainzSearchService.js"
import { findMediaTypeForUserOrGlobal } from "@/repositories/mediaTypeRepository.js"
import { findLogOfUserByMediaId, createLog, updateLog, findLogById } from "@/repositories/logsRepository.js"
import { tagService } from "@/services/tagService.js"
import { createEntry, EntryData } from "@/repositories/logEntryRepository.js"
import { assertRoomForEntries } from "@/services/logService.js"

export type BookMetadata = {
    pageCount?: number | null
    categories?: string[] | null
    publisher?: string | null
    url?: string | null
}

export type CreateImportedMediaInput = {
    userId: string
    // An existing media to attach to as the parent, already resolved by the caller
    parentMediaId?: string | null
    mediaTypeName: string
    mediaData: {
        title: string
        creator: string | null
        creators?: CreatorInput[]
        genres?: string[]
        year: number | null
        source: string
        sourceId: string | null
        description?: string | null
        details?: unknown
        subtype?: string | null
        releaseDate?: Date | string | null
        syncedAt?: Date | string | null
        syncCheckedAt?: Date | string | null
        imageUrl?: string | null
        originalTitle?: string | null
        altTitles?: AltTitleInput[]
        externalIds?: Array<{ provider: string; id?: string; externalId?: string }>
    }
    logData: {
        status?: string | null
        rating?: number | null
        notes?: string | null
        title?: string | null
        /** Only used when a new log is created; defaults to now. */
        loggedAt?: Date | null
        tags?: string[]
    }
    /** One dated experience of the item. Added as a new entry; an existing entry is never overwritten. */
    entry?: EntryData | null
    parent?: {
        title: string
        mediaType?: string
        creator?: string | null
        creators?: CreatorInput[]
        genres?: string[]
        year?: number | null
        source: string
        sourceId: string | null
        description?: string | null
        details?: unknown
        subtype?: string | null
        releaseDate?: Date | string | null
        syncedAt?: Date | string | null
        syncCheckedAt?: Date | string | null
        imageUrl?: string | null
    } | null
}

/**
 * Ensures a system-owned catalogue row exists for the item: resolves the parent, looks it up by external id,
 * creates or updates it, and returns the formatted media. Does not touch the user's log.
 */
export async function findOrCreateCatalogMedia(
    input: {
        userId: string
        mediaTypeName: string
        mediaData: CreateImportedMediaInput["mediaData"]
        parent?: CreateImportedMediaInput["parent"]
        parentMediaId?: string | null
    },
    tx: DbClient
) {
    const { userId, mediaTypeName, mediaData, parent, parentMediaId } = input

    let parentMedia: { id: string } | null = null
    if (parentMediaId) {
        parentMedia = { id: parentMediaId }
    } else if (parent && parent.source && parent.sourceId) {
        parentMedia = await findMediaByProviderId(parent.source, parent.sourceId, tx)
        if (!parentMedia) {
            const parentTypeName = parent.mediaType || mediaTypeName
            const parentType = await findMediaTypeForUserOrGlobal(parentTypeName, userId, tx)
            if (!parentType) {
                throw new AppError("Parent media type not found", 404)
            }
            const systemUser = await findUserByUsername("system", tx)
            if (!systemUser) {
                throw new AppError("System user missing", 500)
            }
            parentMedia = await createMediaRecord(
                {
                    title: parent.title,
                    type: parentType,
                    creator: parent.creator ?? null,
                    year: parent.year ? Number(parent.year) : null,
                    provider: parent.source,
                    providerId: parent.sourceId,
                    description: parent.description ?? null,
                    details: (parent.details ?? null) as Prisma.JsonValue,
                    imageUrl: parent.imageUrl ?? null,
                    userId: systemUser.id,
                    extraGenres: parent.genres,
                    extraCreators: parent.creators,
                    subtype: parent.subtype ?? null,
                    releaseDate: parent.releaseDate ? new Date(parent.releaseDate) : null,
                    syncedAt: parent.syncedAt ? new Date(parent.syncedAt) : null,
                    syncCheckedAt: parent.syncCheckedAt ? new Date(parent.syncCheckedAt) : null,
                },
                tx
            )
        }
    }

    const meta = (mediaData.details ?? {}) as Record<string, unknown>
    const effectiveSubtype = mediaData.subtype || (typeof meta.subtype === "string" ? meta.subtype : null)

    if (!parentMedia && effectiveSubtype === "track" && meta?.mbReleaseGroupId && typeof meta.mbReleaseGroupId === "string") {
        const ext = await tx.mediaExternalId.findFirst({
            where: { provider: "musicbrainz", externalId: meta.mbReleaseGroupId },
            include: { media: true },
        })
        if (ext?.media) {
            parentMedia = ext.media
        }
    }
    if (!parentMedia && effectiveSubtype === "season") {
        const tmdbId = meta?.tmdbId != null ? String(meta.tmdbId) : (mediaData.sourceId?.match(/^tv:(\d+):s\d+$/)?.[1] ?? null)
        if (tmdbId) {
            parentMedia = await findMediaByProviderId("tmdb", `tv:${tmdbId}`, tx)
        }
    }
    let position: number | null = null
    if (meta?.trackNumber != null && !Number.isNaN(Number(meta.trackNumber))) {
        position = Number(meta.trackNumber)
    } else if (meta?.seasonNumber != null && !Number.isNaN(Number(meta.seasonNumber))) {
        position = Number(meta.seasonNumber)
    }

    const mediaType = await findMediaTypeForUserOrGlobal(mediaTypeName, userId, tx)
    if (!mediaType) {
        throw new AppError("Media type not found", 404)
    }

    const lookupKeys: ExternalIdKey[] = []
    if (mediaData.source && mediaData.sourceId) {
        lookupKeys.push({ provider: mediaData.source, externalId: mediaData.sourceId })
    }
    const extraExtIds = (mediaData as Record<string, unknown>).externalIds as Array<{ provider: string; id?: string; externalId?: string }> | undefined
    if (Array.isArray(extraExtIds)) {
        for (const ext of extraExtIds) {
            const extId = ext.externalId ?? ext.id
            if (ext.provider && extId) {
                if (ext.provider === mediaData.source && extId !== mediaData.sourceId) {
                    continue
                }
                lookupKeys.push({ provider: ext.provider, externalId: extId })
            }
        }
    }
    if (meta?.idMal != null && !Number.isNaN(Number(meta.idMal))) {
        lookupKeys.push({ provider: "mal", externalId: String(meta.idMal) })
        const kind = effectiveSubtype ?? mediaData.sourceId?.split("-")[0]
        if (kind) {
            lookupKeys.push({ provider: "mal", externalId: `${kind}-${meta.idMal}` })
        }
    }
    if (meta?.imdb_id != null && typeof meta.imdb_id === "string") {
        lookupKeys.push({ provider: "imdb", externalId: meta.imdb_id })
    }
    if (meta?.imdbId != null && typeof meta.imdbId === "string") {
        lookupKeys.push({ provider: "imdb", externalId: meta.imdbId })
    }
    if (effectiveSubtype !== "track" && meta?.mbReleaseGroupId != null && typeof meta.mbReleaseGroupId === "string") {
        lookupKeys.push({ provider: "musicbrainz", externalId: meta.mbReleaseGroupId })
    }
    if (meta?.mbRecordingId != null && typeof meta.mbRecordingId === "string") {
        lookupKeys.push({ provider: "musicbrainz", externalId: meta.mbRecordingId })
    }

    const attachKeys = [...lookupKeys]
    if (Array.isArray(extraExtIds)) {
        for (const ext of extraExtIds) {
            const extId = ext.externalId ?? ext.id
            if (ext.provider && extId) {
                if (!attachKeys.some(k => k.provider === ext.provider && k.externalId === extId)) {
                    attachKeys.push({ provider: ext.provider, externalId: extId })
                }
                const isCrossProvider = !mediaData.source || toIdSource(ext.provider) !== toIdSource(mediaData.source)
                const isSameSourceId = mediaData.sourceId && extId === mediaData.sourceId
                if ((isCrossProvider || isSameSourceId) && !lookupKeys.some(k => k.provider === ext.provider && k.externalId === extId)) {
                    lookupKeys.push({ provider: ext.provider, externalId: extId })
                }
            }
        }
    }

    const externalKeyMap = await findMediaByExternalIds(lookupKeys, tx)
    let mediaMatch: { id: string; title: string; parentId: string | null; position: number | null } | null = null
    for (const k of lookupKeys) {
        const pk = toIdSource(k.provider)
        if (!pk) continue
        const found = externalKeyMap.get(`${pk}:${k.externalId}`)
        if (found) {
            mediaMatch = found
            break
        }
    }

    let media: Awaited<ReturnType<typeof createMediaRecord>>
    if (mediaMatch) {
        const needsParent = parentMedia && !mediaMatch.parentId
        const needsPos = position != null && mediaMatch.position == null
        if (needsParent || needsPos) {
            await tx.media.update({
                where: { id: mediaMatch.id },
                data: {
                    ...(needsParent ? { parentId: parentMedia!.id } : {}),
                    ...(needsPos ? { position } : {}),
                },
            })
        }
        if (attachKeys.length > 0) {
            await attachExternalIdsToMedia(mediaMatch.id, attachKeys, tx)
        }
        if (mediaData.genres && mediaData.genres.length > 0) {
            await setMediaGenres(mediaMatch.id, mediaData.genres, mediaTypeName, tx)
        }
        if (mediaData.creators && mediaData.creators.length > 0) {
            await setMediaCreators(mediaMatch.id, mediaData.creators, mediaTypeName, mediaData.creator, tx)
        }
        const incomingAltTitles = combineAltTitles(mediaData.originalTitle, mediaData.altTitles)
        if (incomingAltTitles.length > 0) {
            await addMediaAltTitles(mediaMatch.id, mediaMatch.title, incomingAltTitles, tx)
        }
        const updated = await tx.media.findUniqueOrThrow({
            where: { id: mediaMatch.id },
            include: MEDIA_INCLUDE,
        })
        media = formatMedia(updated)
    } else {
        const systemUser = await findUserByUsername("system", tx)
        if (!systemUser) {
            throw new AppError("System user missing", 500)
        }

        media = await createMediaRecord(
            {
                title: mediaData.title,
                type: mediaType,
                creator: mediaData.creator,
                year: mediaData.year,
                provider: mediaData.source,
                providerId: mediaData.sourceId,
                description: mediaData.description ?? null,
                details: (mediaData.details ?? null) as Prisma.JsonValue,
                imageUrl: mediaData.imageUrl ?? null,
                userId: systemUser.id,
                parentId: parentMedia?.id ?? null,
                position: position ?? null,
                extraExternalIds: attachKeys,
                extraGenres: mediaData.genres,
                extraCreators: mediaData.creators,
                subtype: effectiveSubtype,
                releaseDate: mediaData.releaseDate ? new Date(mediaData.releaseDate) : null,
                syncedAt: mediaData.syncedAt ? new Date(mediaData.syncedAt) : null,
                syncCheckedAt: mediaData.syncCheckedAt ? new Date(mediaData.syncCheckedAt) : null,
                originalTitle: mediaData.originalTitle ?? null,
                altTitles: mediaData.altTitles,
            },
            tx
        )
    }

    return media
}

/**
 * Ensures media exists (system-owned)
 * Creates or updates user's log
 */
export async function createImportedMedia(
    input: CreateImportedMediaInput,
    tx: DbClient
) {
    const { userId, mediaTypeName, mediaData, logData, parent, parentMediaId, entry } = input

    const media = await findOrCreateCatalogMedia({ userId, mediaTypeName, mediaData, parent, parentMediaId }, tx)

    const existingLog = await findLogOfUserByMediaId(userId, media.id, tx)

    if (existingLog) {
        // Only the log fields that were sent change; a missing field keeps what the log has
        let log = await updateLog(
            existingLog.id,
            logData.status,
            logData.rating,
            logData.notes,
            tx
        )
        let entryCreated = false
        if (entry) {
            await assertRoomForEntries(existingLog.id, 1, tx)
            await createEntry(existingLog.id, entry, tx)
            entryCreated = true
        }
        if (logData.tags !== undefined) {
            await tagService.resolveAndSyncTags(userId, existingLog.id, logData.tags, tx)
        }
        if (entryCreated || logData.tags !== undefined) {
            log = (await findLogById(existingLog.id, tx))!
        }
        return { media, log, logCreated: false, entryCreated }
    } else {
        let log = await createLog(
            userId,
            media.id,
            logData.status ?? null,
            logData.rating ?? null,
            logData.notes ?? null,
            tx,
            logData.loggedAt ?? null
        )
        if (entry) {
            await createEntry(log.id, entry, tx)
        }
        if (logData.tags !== undefined) {
            await tagService.resolveAndSyncTags(userId, log.id, logData.tags, tx)
        }
        if (entry || logData.tags !== undefined) {
            log = (await findLogById(log.id, tx))!
        }
        return { media, log, logCreated: true, entryCreated: Boolean(entry) }
    }
}

export type PendingMediaEnrichment = {
    tmdb: TmdbEnrichment | null
    rawg: RawgEnrichment | null
    parentMediaId: string | null
}

/** Fetches log-time provider details (TMDB/RAWG/MusicBrainz) before a transaction; mutates new mediaData or returns a patch for existing rows. */
export async function prepareMediaEnrichment(
    userId: string,
    mediaData: {
        source: string
        sourceId: string | null
        creator: string | null
        description?: string | null
        details?: unknown
    },
    parent: MusicParent = null
): Promise<PendingMediaEnrichment> {
    const { parentMediaId } = mediaData.source === "musicbrainz"
        ? await enrichMusicOnLog(mediaData as MusicMediaData, parent)
        : { parentMediaId: null }
    const tmdb = mediaData.source === "tmdb" ? await enrichTmdbOnLog(userId, mediaData) : null
    const rawg = mediaData.source === "rawg" ? await enrichRawgOnLog(userId, mediaData) : null
    return { tmdb, rawg, parentMediaId }
}

export async function withCatalogEnrichment<T>(
    userId: string,
    mediaData: Parameters<typeof prepareMediaEnrichment>[1],
    parent: MusicParent,
    runTx: (parentMediaId: string | null) => Promise<T>,
    client: DbClient = prisma
): Promise<T> {
    const enrichment = await prepareMediaEnrichment(userId, mediaData, parent)
    const result = await runTx(enrichment.parentMediaId)
    await applyMediaEnrichment(enrichment, client)
    return result
}

/** Applies post-transaction provider enrichment returned by prepareMediaEnrichment. Never throws. */
export async function applyMediaEnrichment(enrichment: PendingMediaEnrichment, client: DbClient = prisma): Promise<void> {
    if (enrichment.tmdb?.existingId) {
        const { existingId, mediaType, creator, creators, genres, patch } = enrichment.tmdb
        try {
            await mergeMediaDetails(existingId, patch, client)
            if (creator) await setMediaCreatorIfNull(existingId, creator, client)
            if (genres) await setMediaGenres(existingId, genres, mediaType, client)
            if (creators) await setMediaCreators(existingId, creators, mediaType, creator, client)
        } catch (error: unknown) {
            console.warn("Failed to store TMDB details:", error)
        }
    }
    if (enrichment.rawg?.existingId) {
        const { existingId, existingTitle, creator, creators, description, genres, altTitles, patch } = enrichment.rawg
        try {
            await mergeMediaDetails(existingId, patch, client)
            if (creator) await setMediaCreatorIfNull(existingId, creator, client)
            if (description) await setMediaDescriptionIfNull(existingId, description, client)
            if (genres) await setMediaGenres(existingId, genres, "game", client)
            if (creators) await setMediaCreators(existingId, creators, "game", creator, client)
            if (altTitles && altTitles.length > 0) await addMediaAltTitles(existingId, existingTitle, altTitles, client)
        } catch (error: unknown) {
            console.warn("Failed to store RAWG details:", error)
        }
    }
}
