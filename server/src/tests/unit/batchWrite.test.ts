import { jest } from "@jest/globals"
import type { Prisma, Media } from "@/db.js"
import {
    BATCH_CHUNK_SIZE,
    makeProgressReporter,
    defaultFindExistingMediaMatch,
    normalizeBatchProvider,
    getBatchProvider,
    getBatchProviderId,
    executeBatchImport,
    type BatchRowItem,
} from "@/services/imports/batchWrite.js"
import {
    insertBatchExternalIds,
    insertBatchAltTitles,
    insertBatchGenres,
    insertBatchCreators,
    attachBatchMediaRelations,
    attachExistingSystemMediaExternalIds,
    type BatchMediaRow,
} from "@/services/imports/batchMediaRelations.js"
import prisma from "@/prismaClient.js"

function makeItem(overrides: Partial<BatchRowItem> = {}): BatchRowItem {
    return {
        rowNum: 1,
        title: "Dune",
        mediaData: {
            title: "Dune",
            creator: "Frank Herbert",
            year: 1965,
            provider: "goodreads",
            providerId: "44767458",
            description: "Desert planet",
            imageUrl: null,
        },
        logData: {
            status: "completed",
            rating: 5,
            notes: "Great book",
            loggedAt: new Date("2024-01-01T00:00:00Z"),
            tags: ["sci-fi"],
        },
        ...overrides,
    }
}

describe("batchWrite public helpers", () => {
    test("BATCH_CHUNK_SIZE is 200", () => {
        expect(BATCH_CHUNK_SIZE).toBe(200)
    })

    test("provider normalization and accessors", () => {
        expect(normalizeBatchProvider("GoodReads")).toBe("goodreads")
        expect(normalizeBatchProvider(null)).toBeNull()
        expect(getBatchProvider({ ...makeItem().mediaData, provider: undefined, source: "tmdb" })).toBe("tmdb")
        expect(getBatchProviderId({ ...makeItem().mediaData, providerId: undefined, sourceId: "123" })).toBe("123")
    })

    test("defaultFindExistingMediaMatch matches by externalIds, providerId, null-source, and idMal", () => {
        const media = { id: "m1" } as Media
        const bySourceKey = new Map<string, Media>([
            ["tmdb:100", media],
            ["goodreads:44767458", media],
            ["null-source:goodreads:dune:1965", media],
            ["mal:anime-42", media],
        ])
        const byIdMal = new Map<number, Media>([[99, media]])

        expect(defaultFindExistingMediaMatch(makeItem({ externalIds: [{ provider: "TMDB", id: "100" }] }), bySourceKey, byIdMal)).toBe(media)
        expect(defaultFindExistingMediaMatch(makeItem(), bySourceKey, byIdMal)).toBe(media)
        expect(defaultFindExistingMediaMatch(
            makeItem({ mediaData: { ...makeItem().mediaData, providerId: null } }),
            bySourceKey,
            byIdMal
        )).toBe(media)
        expect(defaultFindExistingMediaMatch(
            makeItem({ mediaData: { ...makeItem().mediaData, provider: null, providerId: null }, idMal: 42, kind: "anime" }),
            bySourceKey,
            byIdMal
        )).toBe(media)
        expect(defaultFindExistingMediaMatch(
            makeItem({ mediaData: { ...makeItem().mediaData, provider: null, providerId: null }, idMal: 99 }),
            bySourceKey,
            byIdMal
        )).toBe(media)
        expect(defaultFindExistingMediaMatch(
            makeItem({ mediaData: { ...makeItem().mediaData, providerId: "missing" } }),
            bySourceKey,
            byIdMal
        )).toBeNull()
    })

    test("makeProgressReporter emits once per integer percent", async () => {
        const seen: Array<[number, number]> = []
        const reporter = makeProgressReporter(2, (p, t) => { seen.push([p, t]) })
        await reporter.start()
        await reporter.row(1)
        await reporter.row(2)
        expect(seen).toEqual([[1, 2], [2, 2]])
    })
})

describe("batchMediaRelations helpers", () => {
    function makeMockTx() {
        return {
            mediaExternalId: { createMany: jest.fn(async () => ({ count: 0 })) },
            mediaAltTitle: { createMany: jest.fn(async () => ({ count: 0 })) },
            genre: {
                createMany: jest.fn(async () => ({ count: 0 })),
                findMany: jest.fn(async () => [{ id: "g1", nameKey: "science fiction" }]),
            },
            mediaGenre: { createMany: jest.fn(async () => ({ count: 0 })) },
            creator: {
                createMany: jest.fn(async () => ({ count: 0 })),
                findMany: jest.fn(async () => [{ id: "c1", nameKey: "frank herbert" }]),
            },
            mediaCreator: { createMany: jest.fn(async () => ({ count: 0 })) },
            media: {
                findMany: jest.fn(async () => [{ id: "m-sys" }]),
            },
        }
    }

    test("insertBatchExternalIds collects primary, externalIds, and idMal", async () => {
        const tx = makeMockTx()
        const rows: BatchMediaRow[] = [
            {
                mediaId: "m1",
                item: makeItem({
                    externalIds: [{ provider: "isbn13", id: "9780441172719" }],
                    idMal: 77,
                }),
            },
            { mediaId: undefined, item: makeItem({ rowNum: 2 }) },
        ]
        await insertBatchExternalIds(rows, tx as unknown as Prisma.TransactionClient)
        expect(tx.mediaExternalId.createMany).toHaveBeenCalledWith({
            data: [
                { mediaId: "m1", provider: "goodreads", externalId: "44767458" },
                { mediaId: "m1", provider: "isbn13", externalId: "9780441172719" },
                { mediaId: "m1", provider: "mal", externalId: "77" },
            ],
            skipDuplicates: true,
        })
    })

    test("insertBatchAltTitles combines originalTitle and altTitles and skips duplicates of main title", async () => {
        const tx = makeMockTx()
        const row: BatchMediaRow = {
            mediaId: "m1",
            item: makeItem({ altTitles: [{ title: "Dune Messiah", kind: "alternate", language: "en" }] }),
        }
        const originalMap = new Map<BatchMediaRow, string | null>([[row, "デューン"]])
        await insertBatchAltTitles([row], originalMap, tx as unknown as Prisma.TransactionClient)
        expect(tx.mediaAltTitle.createMany).toHaveBeenCalledTimes(1)
        const arg = (tx.mediaAltTitle.createMany.mock.calls[0] as unknown as [{ data: Array<{ title: string; kind: string }> }])[0]
        expect(arg.data.map(d => d.title)).toEqual(["デューン", "Dune Messiah"])
    })

    test("insertBatchGenres deduplicates, filters junk, and links genres", async () => {
        const tx = makeMockTx()
        const rows: BatchMediaRow[] = [
            { mediaId: "m1", item: makeItem({ genres: ["Science Fiction", "science fiction", "  "] }) },
        ]
        await insertBatchGenres(rows, "book", tx as unknown as Prisma.TransactionClient)
        expect(tx.genre.createMany).toHaveBeenCalledWith({
            data: [{ name: "Science Fiction", nameKey: "science fiction" }],
            skipDuplicates: true,
        })
        expect(tx.mediaGenre.createMany).toHaveBeenCalledWith({
            data: [{ mediaId: "m1", genreId: "g1", position: 0 }],
            skipDuplicates: true,
        })
    })

    test("insertBatchCreators falls back to mediaData.creator and links creators", async () => {
        const tx = makeMockTx()
        const rows: BatchMediaRow[] = [{ mediaId: "m1", item: makeItem() }]
        await insertBatchCreators(rows, "book", tx as unknown as Prisma.TransactionClient)
        expect(tx.creator.createMany).toHaveBeenCalledWith({
            data: [{ name: "Frank Herbert", nameKey: "frank herbert" }],
            skipDuplicates: true,
        })
        expect(tx.mediaCreator.createMany).toHaveBeenCalledWith({
            data: [{ mediaId: "m1", creatorId: "c1", role: "author", position: 0 }],
            skipDuplicates: true,
        })
    })

    test("attachBatchMediaRelations coordinates all four relation inserts", async () => {
        const tx = makeMockTx()
        const row: BatchMediaRow = { mediaId: "m1", item: makeItem({ genres: ["Science Fiction"] }) }
        const originalMap = new Map<BatchMediaRow, string | null>([[row, "デューン"]])
        await attachBatchMediaRelations([row], originalMap, "book", tx as unknown as Prisma.TransactionClient)
        expect(tx.mediaExternalId.createMany).toHaveBeenCalledTimes(1)
        expect(tx.mediaAltTitle.createMany).toHaveBeenCalledTimes(1)
        expect(tx.mediaGenre.createMany).toHaveBeenCalledTimes(1)
        expect(tx.mediaCreator.createMany).toHaveBeenCalledTimes(1)
    })

    test("attachExistingSystemMediaExternalIds only attaches external IDs for system-owned non-new media", async () => {
        const tx = makeMockTx()
        const chunk = [
            { action: "new_media_and_log", mediaId: "m-new", item: makeItem({ externalIds: [{ provider: "isbn13", id: "111" }] }) },
            { action: "existing_media_new_log", mediaId: "m-sys", item: makeItem({ externalIds: [{ provider: "isbn13", id: "222" }] }) },
            { action: "gap_fill", mediaId: "m-user", item: makeItem({ externalIds: [{ provider: "isbn13", id: "333" }] }) },
        ]
        await attachExistingSystemMediaExternalIds(chunk, "sys-user", tx as unknown as Prisma.TransactionClient)
        expect(tx.mediaExternalId.createMany).toHaveBeenCalledWith({
            data: [{ mediaId: "m-sys", provider: "isbn13", externalId: "222" }],
            skipDuplicates: true,
        })
    })
})

describe("executeBatchImport", () => {
    afterEach(() => {
        jest.restoreAllMocks()
    })

    test("returns immediately for empty items", async () => {
        const result = await executeBatchImport({
            userId: "u1",
            systemUserId: "sys",
            mediaTypeId: "mt-book",
            items: [],
            computeGapFill: () => null,
        })
        expect(result).toEqual({ imported: 0, updated: 0, skipped: 0, failures: [] })
    })

    test("records chunk failures for all rows when chunk transaction throws", async () => {
        jest.spyOn(prisma.mediaExternalId, "findMany").mockResolvedValue([] as never)
        jest.spyOn(prisma.userLogs, "findMany").mockResolvedValue([] as never)
        jest.spyOn(prisma.logEntry, "findMany").mockResolvedValue([] as never)
        jest.spyOn(prisma.logTag, "findMany").mockResolvedValue([] as never)
        jest.spyOn(prisma.mediaType, "findUnique").mockResolvedValue({ id: "mt-book", name: "book" } as never)
        jest.spyOn(prisma, "$transaction").mockRejectedValue(new Error("DB deadlock"))

        const progressCalls: Array<[number, number]> = []
        const result = await executeBatchImport({
            userId: "u1",
            systemUserId: "sys",
            mediaTypeId: "mt-book",
            items: [makeItem({ rowNum: 1, title: "Dune" }), makeItem({ rowNum: 2, title: "Dune" })],
            computeGapFill: () => null,
            onProgress: (p, t) => { progressCalls.push([p, t]) },
        })

        expect(result.imported).toBe(0)
        expect(result.skipped).toBe(0)
        expect(result.failures).toEqual([
            { row: 1, title: "Dune", reason: "DB deadlock" },
            { row: 2, title: "Dune", reason: "DB deadlock" },
        ])
        expect(progressCalls).toEqual([[2, 2]])
    })
})
