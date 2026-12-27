import prisma from "@/prismaClient.js"
import { DbClient } from "@/db.js"
import { Prisma } from "@/generated/prisma/client.js"
import { OpenLibraryBook } from "@/schemas/search/bookSchemas.js"
import { SearchResult } from "@/schemas/search/searchSchemas.js"
import { openLibraryService, extractEditionAltTitles } from "@/services/search/openLibrarySearchService.js"
import { isJunkGenre } from "./genreService.js"
import { findOtherMediaWithProviderId } from "@/repositories/mediaRepository.js"
import { mergeMediaInto, inTransaction } from "@/services/mediaMergeService.js"
import { applySearchResultToMedia, StoredMedia } from "./applySearchResult.js"

export interface PromoteGoodreadsMedia extends StoredMedia {
    providerId: string | null
}

export type PromoteGoodreadsOutcome =
    | { outcome: "merged"; mergedInto: string }
    | { outcome: "promoted" }
    | { outcome: "merge_failed" }

export async function promoteGoodreadsToOpenLibrary(
    media: PromoteGoodreadsMedia,
    doc: OpenLibraryBook,
    opts: { db?: DbClient; now?: Date; onMergeError?: "throw" | "skip" } = {}
): Promise<PromoteGoodreadsOutcome> {
    const db = opts.db ?? prisma
    const now = opts.now ?? new Date()

    // Another edition of this book already holds the work: the two become one item
    const otherId = await findOtherMediaWithProviderId("openlibrary", doc.key, media.id, db)
    if (otherId) {
        try {
            await inTransaction(db, (tx) => mergeMediaInto(media.id, otherId, tx))
            return { outcome: "merged", mergedInto: otherId }
        } catch (error: unknown) {
            if (opts.onMergeError === "skip") {
                // Can't merge (e.g. the other row isn't system-owned): leave this row as it is
                console.warn("Open Library sync could not merge an edition:", error)
                return { outcome: "merge_failed" }
            }
            throw error
        }
    }

    const altTitles = extractEditionAltTitles(doc)

    const result: SearchResult = {
        mediaType: "book",
        source: "openlibrary",
        sourceId: doc.key,
        title: media.title,
        ...(altTitles ? { altTitles } : {}),
        description: media.description,
        creator: media.creator,
        year: doc.first_publish_year != null ? String(doc.first_publish_year) : (media.year != null ? String(media.year) : null),
        imageUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : media.imageUrl,
        genres: (doc.subject ?? []).filter(s => !isJunkGenre(s, "book")).slice(0, 3),
        creators: doc.author_name?.length ? doc.author_name.map(name => ({ name, role: "author" })) : undefined,
        details: {
            ...(doc.number_of_pages_median != null ? { pageCount: doc.number_of_pages_median } : {}),
            ...(doc.publisher?.[0] != null ? { publisher: doc.publisher[0] } : {}),
        },
    }

    await applySearchResultToMedia(media, result, {
        mediaTypeName: "book",
        keepDetails: ["pageCount", "publisher"],
        data: { provider: "openlibrary", providerId: doc.key },
        externalIds: [
            ...(media.providerId ? [{ provider: "goodreads", externalId: media.providerId }] : []),
            ...(doc.key ? [{ provider: "openlibrary", externalId: doc.key }] : []),
        ],
        now,
        db,
    })

    return { outcome: "promoted" }
}

export interface OpenLibrarySyncResult {
    processed: number
    updated: number
}

// Bounded batch size keeping URL query length well under limit (≤ 50)
export const OL_BATCH_SIZE = 40
const MAX_CONSECUTIVE_FAILURES = 3

function cleanIsbn(val: unknown): string | null {
    if (typeof val !== "string" && typeof val !== "number") return null
    const s = String(val).replace(/["'= -]/g, "").trim()
    return s.length > 0 ? s : null
}

export async function syncOpenLibraryBooks(
    db: DbClient = prisma,
    updateProgress?: (pct: number) => Promise<void>
): Promise<OpenLibrarySyncResult> {
    let totalProcessed = 0
    let totalUpdated = 0
    let consecutiveFailures = 0
    const failedMediaIds = new Set<string>()

    const totalRaw = await db.$queryRaw<Array<{ count: bigint | number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS count
        FROM "Media"
        WHERE provider = 'goodreads'
          AND "syncCheckedAt" IS NULL
    `)
    const total = Number(totalRaw[0]?.count ?? 0)

    if (total === 0) {
        if (updateProgress) await updateProgress(100)
        return { processed: 0, updated: 0 }
    }

    while (true) {
        const excludeClause = failedMediaIds.size > 0
            ? Prisma.sql`AND id NOT IN (${Prisma.join(Array.from(failedMediaIds))})`
            : Prisma.empty

        const candidates = await db.$queryRaw<Array<{
            id: string
            title: string
            description: string | null
            creator: string | null
            year: number | null
            imageUrl: string | null
            providerId: string | null
            details: unknown
        }>>(Prisma.sql`
            SELECT id, title, description, creator, year, "imageUrl", "providerId", details
            FROM "Media"
            WHERE provider = 'goodreads'
              AND "syncCheckedAt" IS NULL
              ${excludeClause}
            ORDER BY id ASC
            LIMIT ${OL_BATCH_SIZE}
        `)

        if (!candidates || candidates.length === 0) {
            break
        }

        // 1. Gather ISBNs for batch lookup
        const candidateIds = candidates.map(c => c.id)
        const extIds = await db.mediaExternalId.findMany({
            where: {
                mediaId: { in: candidateIds },
                provider: { in: ["isbn13", "isbn"] },
            },
        })
        const extIdByMedia = new Map<string, string>()
        for (const e of extIds) {
            const cleaned = cleanIsbn(e.externalId)
            if (cleaned && !extIdByMedia.has(e.mediaId)) {
                extIdByMedia.set(e.mediaId, cleaned)
            }
        }

        const rowIsbnMap = new Map<string, string>()
        const isbnsToQuery: string[] = []

        for (const c of candidates) {
            const isbn = extIdByMedia.get(c.id) ?? null
            if (isbn) {
                rowIsbnMap.set(c.id, isbn)
                if (!isbnsToQuery.includes(isbn)) {
                    isbnsToQuery.push(isbn)
                }
            }
        }

        // 2. Batch search for all ISBNs in candidates (if any)
        let docByIsbn = new Map<string, OpenLibraryBook>()
        let batchIsbnSearchFailed = false

        if (isbnsToQuery.length > 0) {
            try {
                docByIsbn = await openLibraryService.findByIsbns(isbnsToQuery)
                consecutiveFailures = 0
            } catch {
                batchIsbnSearchFailed = true
            }

            if (batchIsbnSearchFailed) {
                consecutiveFailures++
                for (const c of candidates) {
                    if (rowIsbnMap.has(c.id)) {
                        failedMediaIds.add(c.id)
                    }
                }
                if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
                    console.warn(`Open Library sync stopped early: ${consecutiveFailures} consecutive failures`)
                    break
                }
            }
        }

        // 3. For each candidate: update from ISBN match, or fallback to title + author
        for (const item of candidates) {
            if (failedMediaIds.has(item.id)) continue

            const isbn = rowIsbnMap.get(item.id)
            let matchedDoc: OpenLibraryBook | null = isbn ? (docByIsbn.get(isbn) ?? null) : null

            // If no ISBN match, try title + author
            if (!matchedDoc) {
                let singleSearchFailed = false
                try {
                    matchedDoc = await openLibraryService.findByTitleAuthor(item.title, item.creator)
                    consecutiveFailures = 0
                } catch {
                    singleSearchFailed = true
                }

                if (singleSearchFailed) {
                    consecutiveFailures++
                    failedMediaIds.add(item.id)
                    if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
                        console.warn(`Open Library sync stopped early: ${consecutiveFailures} consecutive failures`)
                        break
                    }
                    continue // Failure never stamps, leave for next run
                }
            }

            const now = new Date()

            let promotedOrMerged = false
            if (matchedDoc) {
                const res = await promoteGoodreadsToOpenLibrary(item, matchedDoc, { db, now, onMergeError: "skip" })
                if (res.outcome === "merged" || res.outcome === "promoted") {
                    totalUpdated++
                    promotedOrMerged = true
                }
            }

            if (!promotedOrMerged) {
                // Open Library has no match (or merge failed): stamp syncCheckedAt so row isn't retried every start
                await db.media.update({
                    where: { id: item.id },
                    data: { syncCheckedAt: now },
                })
            }

            totalProcessed++
        }

        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
            break
        }

        if (updateProgress) {
            const pct = total > 0
                ? Math.min(99, Math.floor(100 * (totalProcessed + failedMediaIds.size) / total))
                : 100
            await updateProgress(pct)
        }
    }

    if (updateProgress) {
        await updateProgress(100)
    }

    return { processed: totalProcessed, updated: totalUpdated }
}

export const openLibrarySyncService = {
    syncOpenLibraryBooks,
}
