import { jest, describe, it, expect, beforeEach } from "@jest/globals"
import {
    altTitleKey,
    collectAlternateTitles,
    combineAltTitles,
    normalizeAltTitles,
    addMediaAltTitles,
    syncMediaAltTitles,
    clearMediaAltTitles,
    MAX_ALT_TITLES_PER_MEDIA,
} from "@/services/altTitleService.js"
import type { DbClient } from "@/db.js"
import { searchMediaSchema } from "@/schemas/mediaSchemas.js"
import { createMediaAndLogSchema } from "@/schemas/search/searchSchemas.js"

function makeMockDb(existingCount = 0) {
    return {
        mediaAltTitle: {
            count: jest.fn<(args: { where: unknown }) => Promise<number>>().mockResolvedValue(existingCount),
            createMany: jest.fn<(args: { data: unknown[]; skipDuplicates?: boolean }) => Promise<{ count: number }>>().mockResolvedValue({ count: 0 }),
            deleteMany: jest.fn<(args: { where: unknown }) => Promise<{ count: number }>>().mockResolvedValue({ count: 0 }),
        },
    }
}

describe("altTitleService", () => {
    beforeEach(() => {
        jest.clearAllMocks()
    })

    describe("altTitleKey", () => {
        it("trims, lowercases, and collapses internal whitespace", () => {
            expect(altTitleKey("  Sen   to\tChihiro\nno  Kamikakushi  ")).toBe("sen to chihiro no kamikakushi")
        })
    })

    describe("collectAlternateTitles", () => {
        it("deduplicates by collapsed whitespace key, excludes matches, omits blank language, and enforces max", () => {
            const result = collectAlternateTitles(
                [
                    null,
                    "   ",
                    "Foo   Bar",
                    "  foo bar ",
                    { title: "Excluded  Title", language: "English" },
                    { title: "Second", language: "   " },
                    { title: "Third", language: "  French  " },
                    "Fourth",
                ],
                { exclude: ["excluded title", null], max: 2 }
            )
            expect(result).toEqual([
                { title: "Foo   Bar", kind: "alternate" },
                { title: "Second", kind: "alternate" },
            ])
        })

        it("preserves non-empty trimmed language and handles max <= 0", () => {
            expect(
                collectAlternateTitles([{ title: "Der Fremde", language: " German " }])
            ).toEqual([{ title: "Der Fremde", kind: "alternate", language: "German" }])
            expect(collectAlternateTitles(["A"], { max: 0 })).toEqual([])
        })
    })

    describe("normalizeAltTitles", () => {
        it("trims title and language, drops empty entries and canonical-title matches", () => {
            const result = normalizeAltTitles("Spirited Away", [
                { title: "   " },
                { title: "  spirited   away  ", kind: "original" },
                { title: "  千と千尋の神隠し  ", kind: "original", language: "  ja  " },
                { title: "Le Voyage de Chihiro", language: "   " },
            ])

            expect(result).toEqual([
                {
                    title: "千と千尋の神隠し",
                    titleKey: "千と千尋の神隠し",
                    kind: "original",
                    language: "ja",
                },
                {
                    title: "Le Voyage de Chihiro",
                    titleKey: "le voyage de chihiro",
                    kind: "alternate",
                    language: null,
                },
            ])
        })

        it("deduplicates by titleKey, preferring original over alternate and preserving non-null language", () => {
            const result = normalizeAltTitles("Attack on Titan", [
                { title: "Shingeki no Kyojin", kind: "alternate", language: "ja-Latn" },
                { title: "  shingeki   no kyojin ", kind: "original", language: null },
            ])

            expect(result).toEqual([
                {
                    title: "Shingeki no Kyojin",
                    titleKey: "shingeki no kyojin",
                    kind: "original",
                    language: "ja-Latn",
                },
            ])
        })

        it("orders original entries before alternates and enforces the max cap", () => {
            const inputs = [
                ...Array.from({ length: MAX_ALT_TITLES_PER_MEDIA }, (_, i) => ({
                    title: `Alt ${i + 1}`,
                    kind: "alternate" as const,
                })),
                { title: "Original Title", kind: "original" as const },
            ]

            const result = normalizeAltTitles("Canonical", inputs)
            expect(result).toHaveLength(MAX_ALT_TITLES_PER_MEDIA)
            expect(result[0].title).toBe("Original Title")
            expect(result[0].kind).toBe("original")
            expect(result[result.length - 1].title).toBe(`Alt ${MAX_ALT_TITLES_PER_MEDIA - 1}`)
        })
    })

    describe("addMediaAltTitles", () => {
        it("skips DB calls when normalized inputs are empty", async () => {
            const db = makeMockDb(0)
            await addMediaAltTitles("m1", "Same", [{ title: "same" }], db as unknown as DbClient)
            expect(db.mediaAltTitle.count).not.toHaveBeenCalled()
            expect(db.mediaAltTitle.createMany).not.toHaveBeenCalled()
        })

        it("returns early when media is already at the cap", async () => {
            const db = makeMockDb(MAX_ALT_TITLES_PER_MEDIA)
            await addMediaAltTitles("m1", "Dune", [{ title: "Dune Messiah" }], db as unknown as DbClient)
            expect(db.mediaAltTitle.count).toHaveBeenCalledWith({ where: { mediaId: "m1" } })
            expect(db.mediaAltTitle.createMany).not.toHaveBeenCalled()
        })

        it("inserts only remaining room with skipDuplicates", async () => {
            const db = makeMockDb(MAX_ALT_TITLES_PER_MEDIA - 2)
            await addMediaAltTitles(
                "m1",
                "Canonical",
                [
                    { title: "A" },
                    { title: "B" },
                    { title: "C" },
                ],
                db as unknown as DbClient
            )
            expect(db.mediaAltTitle.createMany).toHaveBeenCalledWith({
                data: [
                    { mediaId: "m1", title: "A", titleKey: "a", kind: "alternate", language: null },
                    { mediaId: "m1", title: "B", titleKey: "b", kind: "alternate", language: null },
                ],
                skipDuplicates: true,
            })
        })
    })

    describe("syncMediaAltTitles", () => {
        it("deletes requested kinds before inserting remaining room", async () => {
            const db = makeMockDb(1)
            await syncMediaAltTitles(
                "m1",
                "Canonical",
                [{ title: "New Orig", kind: "original" }],
                { replaceOriginal: true, replaceAlternates: false },
                db as unknown as DbClient
            )

            expect(db.mediaAltTitle.deleteMany).toHaveBeenCalledTimes(1)
            expect(db.mediaAltTitle.deleteMany).toHaveBeenCalledWith({
                where: { mediaId: "m1", kind: "original" },
            })
            expect(db.mediaAltTitle.createMany).toHaveBeenCalledWith({
                data: [
                    { mediaId: "m1", title: "New Orig", titleKey: "new orig", kind: "original", language: null },
                ],
                skipDuplicates: true,
            })
        })

        it("deletes existing original row even when incoming list is empty", async () => {
            const db = makeMockDb(0)
            await syncMediaAltTitles(
                "m1",
                "Canonical",
                [],
                { replaceOriginal: true },
                db as unknown as DbClient
            )
            expect(db.mediaAltTitle.deleteMany).toHaveBeenCalledWith({
                where: { mediaId: "m1", kind: "original" },
            })
            expect(db.mediaAltTitle.createMany).not.toHaveBeenCalled()
        })

        it("issues a single deleteMany when both replaceOriginal and replaceAlternates are true", async () => {
            const db = makeMockDb(0)
            await syncMediaAltTitles(
                "m1",
                "Canonical",
                [{ title: "Alt", kind: "alternate" }],
                { replaceOriginal: true, replaceAlternates: true },
                db as unknown as DbClient
            )
            expect(db.mediaAltTitle.deleteMany).toHaveBeenCalledTimes(1)
            expect(db.mediaAltTitle.deleteMany).toHaveBeenCalledWith({
                where: { mediaId: "m1" },
            })
        })
    })

    describe("combineAltTitles", () => {
        it("prepends originalTitle with kind original when present", () => {
            expect(combineAltTitles("Orig", [{ title: "Alt" }])).toEqual([
                { title: "Orig", kind: "original" },
                { title: "Alt" },
            ])
        })

        it("returns alternates only when originalTitle is null or empty", () => {
            expect(combineAltTitles(null, [{ title: "Alt" }])).toEqual([{ title: "Alt" }])
            expect(combineAltTitles("", undefined)).toEqual([])
        })
    })

    describe("clearMediaAltTitles", () => {
        it("deletes all MediaAltTitle rows for the media", async () => {
            const db = makeMockDb()
            await clearMediaAltTitles("m1", db as unknown as DbClient)
            expect(db.mediaAltTitle.deleteMany).toHaveBeenCalledWith({ where: { mediaId: "m1" } })
        })
    })

    describe("searchMediaSchema altTitle pass-through", () => {
        const baseMedia = {
            title: "Parasite",
            mediaType: "movie",
            creator: "Bong Joon-ho",
            year: "2019",
            description: null,
            source: "tmdb",
            imageUrl: null,
            sourceId: "496243",
            originalTitle: " 기생충 ",
            altTitles: [
                { title: " 기생충 ", kind: "original" as const, language: " ko " },
                { title: "Gisaengchung", kind: "alternate" as const, language: "ko-Latn" },
            ],
        }

        it("preserves originalTitle and altTitles in searchMediaSchema.parse", () => {
            const parsed = searchMediaSchema.parse(baseMedia)
            expect(parsed.originalTitle).toBe("기생충")
            expect(parsed.altTitles).toEqual([
                { title: "기생충", kind: "original", language: "ko" },
                { title: "Gisaengchung", kind: "alternate", language: "ko-Latn" },
            ])
        })

        it("forwards originalTitle and altTitles through createMediaAndLogSchema", () => {
            const parsed = createMediaAndLogSchema.parse({
                mediaData: baseMedia,
                logData: { status: "completed" },
            })
            expect(parsed.mediaData.originalTitle).toBe("기생충")
            expect(parsed.mediaData.altTitles).toEqual([
                { title: "기생충", kind: "original", language: "ko" },
                { title: "Gisaengchung", kind: "alternate", language: "ko-Latn" },
            ])
        })
    })
})
