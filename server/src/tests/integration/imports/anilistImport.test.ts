import { jest } from "@jest/globals"
import { AppError } from "@/api/domain/error.js"
import { animeDetailsSchema, mangaDetailsSchema } from "@/schemas/detailsSchemas.js"
import {
    mapAniListEntryToImportItem,
    fetchAniListCollection,
    runAniListImport,
} from "@/services/imports/anilistImportService.js"
import { prisma } from "@/tests/jest.setup.js"

describe("anilistImportService", () => {
    let fetchSpy: jest.SpiedFunction<typeof globalThis.fetch>

    beforeEach(() => {
        fetchSpy = jest.spyOn(globalThis, "fetch")
    })

    afterEach(() => {
        fetchSpy.mockRestore()
    })

    test("maps ANIME entry accurately including details schema, status, rating, dates, progress, and studios", () => {
        const mapped = mapAniListEntryToImportItem(
            {
                status: "COMPLETED",
                score: 88,
                progress: 24,
                notes: "  Great show  ",
                startedAt: { year: 2023, month: 4, day: 1 },
                completedAt: { year: 2023, month: 6, day: 15 },
                media: {
                    id: 101,
                    idMal: 505,
                    title: {
                        english: "Example Anime",
                        romaji: "Tatoe Anime",
                        native: "例アニメ",
                    },
                    synonyms: ["Sample Show", "  Tatoe Anime  ", "Example Anime"],
                    coverImage: {
                        extraLarge: "https://example.com/xl.jpg",
                        large: "https://example.com/l.jpg",
                    },
                    description: "A test anime description.",
                    genres: ["Action", "Drama"],
                    format: "TV",
                    episodes: 24,
                    duration: 24,
                    averageScore: 84,
                    seasonYear: 2020,
                    studios: {
                        nodes: [{ name: "Studio One" }, { name: "Studio Two" }],
                    },
                },
            },
            "anime"
        )

        expect(mapped.kind).toBe("anime")
        expect(mapped.idMal).toBe(505)
        expect(mapped.mediaData.title).toBe("Example Anime")
        expect(mapped.mediaData.originalTitle).toBe("例アニメ")
        expect(mapped.mediaData.altTitles).toEqual([
            { title: "Tatoe Anime", kind: "alternate" },
            { title: "Sample Show", kind: "alternate" },
        ])
        expect(mapped.mediaData.creator).toBe("Studio One, Studio Two")
        expect(mapped.mediaData.source).toBe("anilist")
        expect(mapped.mediaData.sourceId).toBe("101")
        expect(mapped.mediaData.externalIds).toEqual([{ provider: "anilist", id: "101" }])
        expect(mapped.mediaData.imageUrl).toBe("https://example.com/xl.jpg")
        expect(mapped.mediaData.year).toBe(2020)

        expect(() => animeDetailsSchema.parse(mapped.mediaData.details)).not.toThrow()
        expect(mapped.mediaData.details).toEqual({
            format: "TV",
            episodeCount: 24,
            durationSec: 24 * 60,
            score: 84,
            scoreScale: "anilist_100",
        })

        expect(mapped.logData.status).toBe("completed")
        expect(mapped.logData.rating).toBe(88)
        expect(mapped.logData.notes).toBe("Great show")
        expect(mapped.entry).toEqual({
            startedAt: new Date(Date.UTC(2023, 3, 1, 12)),
            finishedAt: new Date(Date.UTC(2023, 5, 15, 12)),
            progressEpisodes: 24,
            progressChapters: null,
            progressVolumes: null,
        })
    })

    test("maps MANGA entry accurately including details schema, status, progress, and story/art staff", () => {
        const mapped = mapAniListEntryToImportItem(
            {
                status: "CURRENT",
                score: 0,
                progress: 42,
                progressVolumes: 5,
                notes: null,
                startedAt: { year: 2024, month: 1, day: 10 },
                completedAt: null,
                media: {
                    id: 202,
                    title: {
                        english: null,
                        romaji: "Tatoe Manga",
                        native: "例漫画",
                    },
                    coverImage: {
                        large: "https://example.com/manga-l.jpg",
                    },
                    genres: ["Fantasy"],
                    format: "MANGA",
                    chapters: 120,
                    volumes: 12,
                    averageScore: null,
                    startDate: { year: 2019, month: 3, day: 1 },
                    staff: {
                        edges: [
                            { role: "Story & Art", node: { name: { full: "Mangaka A" } } },
                            { role: "Editor", node: { name: { full: "Editor B" } } },
                        ],
                    },
                },
            },
            "manga"
        )

        expect(mapped.kind).toBe("manga")
        expect(mapped.idMal).toBeNull()
        expect(mapped.mediaData.title).toBe("Tatoe Manga")
        expect(mapped.mediaData.originalTitle).toBe("例漫画")
        expect(mapped.mediaData.creator).toBe("Mangaka A")
        expect(mapped.mediaData.year).toBe(2019)

        expect(() => mangaDetailsSchema.parse(mapped.mediaData.details)).not.toThrow()
        expect(mapped.mediaData.details).toEqual({
            format: "MANGA",
            chapterCount: 120,
            volumeCount: 12,
            score: null,
            scoreScale: null,
        })

        expect(mapped.logData.status).toBe("in progress")
        expect(mapped.logData.rating).toBeNull()
        expect(mapped.entry).toEqual({
            startedAt: new Date(Date.UTC(2024, 0, 10, 12)),
            finishedAt: null,
            progressEpisodes: null,
            progressChapters: 42,
            progressVolumes: 5,
        })
    })

    test("clamps inverted dates and handles missing month/day gracefully", () => {
        const mapped = mapAniListEntryToImportItem(
            {
                status: "COMPLETED",
                score: 75.6,
                startedAt: { year: 2024, month: null, day: null },
                completedAt: { year: 2023, month: 11, day: null },
                media: {
                    id: 303,
                    title: { romaji: "Date Edge" },
                },
            },
            "anime"
        )

        const expectedCompleted = new Date(Date.UTC(2023, 10, 1, 12))
        expect(mapped.logData.rating).toBe(76)
        expect(mapped.entry?.startedAt).toEqual(expectedCompleted)
        expect(mapped.entry?.finishedAt).toEqual(expectedCompleted)
    })

    test("throws 404 AppError when AniList returns HTTP 404", async () => {
        fetchSpy.mockResolvedValueOnce(
            new Response(JSON.stringify({ errors: [{ message: "Not Found.", status: 404 }] }), {
                status: 404,
                headers: { "Content-Type": "application/json" },
            })
        )

        await expect(fetchAniListCollection("missing-user", "ANIME")).rejects.toMatchObject({
            status: 404,
            message: "AniList user not found or profile is private",
        })
    })

    test("throws 404 AppError when AniList returns GraphQL User not found error", async () => {
        fetchSpy.mockResolvedValueOnce(
            new Response(JSON.stringify({ errors: [{ message: "User not found" }] }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            })
        )

        const promise = fetchAniListCollection("ghost", "MANGA")
        await expect(promise).rejects.toBeInstanceOf(AppError)
        await expect(promise).rejects.toMatchObject({
            status: 404,
            message: "AniList user not found or profile is private",
        })
    })

    test("deduplicates entries repeated across custom AniList lists", async () => {
        fetchSpy.mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    data: {
                        MediaListCollection: {
                            lists: [
                                { entries: [{ status: "COMPLETED", media: { id: 1, title: { romaji: "One" } } }] },
                                {
                                    entries: [
                                        { status: "COMPLETED", media: { id: 1, title: { romaji: "One" } } },
                                        { status: "PLANNING", media: { id: 2, title: { romaji: "Two" } } },
                                    ],
                                },
                            ],
                        },
                    },
                }),
                { status: 200, headers: { "Content-Type": "application/json" } }
            )
        )

        const entries = await fetchAniListCollection("alice", "ANIME")
        expect(entries.map((e) => e.media.id)).toEqual([1, 2])
    })

    test("forwards idMal and skips already-logged MAL anime during runAniListImport", async () => {
        const user = await prisma.user.create({
            data: {
                username: `anilist_mal_dedup_${Date.now()}`,
                password: "hashed-password",
            },
        })
        const systemUser = await prisma.user.findUniqueOrThrow({ where: { username: "system" } })
        const animeType = await prisma.mediaType.findFirstOrThrow({
            where: { name: { equals: "anime", mode: "insensitive" }, userId: systemUser.id },
        })
        const existingMedia = await prisma.media.create({
            data: {
                title: "Existing MAL Anime",
                userId: systemUser.id,
                mediaTypeId: animeType.id,
                provider: "mal",
                providerId: "anime-99001",
            },
        })
        await prisma.mediaExternalId.create({
            data: {
                mediaId: existingMedia.id,
                provider: "mal",
                externalId: "anime-99001",
            },
        })
        await prisma.userLogs.create({
            data: {
                userId: user.id,
                mediaId: existingMedia.id,
                status: "completed",
                rating: 90,
            },
        })

        try {
            // 1. ANIME collection request
            fetchSpy.mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        data: {
                            MediaListCollection: {
                                lists: [
                                    {
                                        entries: [
                                            {
                                                status: "COMPLETED",
                                                score: 80,
                                                media: { id: 88001, idMal: 99001, title: { romaji: "Existing MAL Anime" } },
                                            },
                                            {
                                                status: "PLANNING",
                                                media: { id: 88002, idMal: 99002, title: { romaji: "Brand New Anime" } },
                                            },
                                        ],
                                    },
                                ],
                            },
                        },
                    }),
                    { status: 200, headers: { "Content-Type": "application/json" } }
                )
            )
            // 2. MANGA collection request
            fetchSpy.mockResolvedValueOnce(
                new Response(
                    JSON.stringify({ data: { MediaListCollection: { lists: [] } } }),
                    { status: 200, headers: { "Content-Type": "application/json" } }
                )
            )

            const result = await runAniListImport(user.id, "dedupuser")
            expect(result.skipped).toBe(1)
            expect(result.imported).toBe(1)

            // Verify query requested idMal and synonyms
            const reqBody = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body ?? "{}")) as { query?: string }
            expect(reqBody.query).toContain("idMal")
            expect(reqBody.query).toContain("synonyms")

            // Verify new item also received its mal externalId
            const newMalExt = await prisma.mediaExternalId.findFirst({
                where: { provider: "mal", externalId: "99002" },
            })
            expect(newMalExt).not.toBeNull()
        } finally {
            await prisma.userLogs.deleteMany({ where: { userId: user.id } })
            const created = await prisma.media.findMany({
                where: { provider: "anilist", providerId: { in: ["88001", "88002"] } },
                select: { id: true },
            })
            if (created.length > 0) {
                await prisma.media.deleteMany({ where: { id: { in: created.map((m) => m.id) } } })
            }
            await prisma.media.deleteMany({ where: { id: existingMedia.id } })
            await prisma.user.deleteMany({ where: { id: user.id } })
        }
    })
})
