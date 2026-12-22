import { jest } from "@jest/globals"
import { prisma } from "@/tests/jest.setup.js"
import { mediaRefreshService } from "@/services/mediaRefreshService.js"
import { rawgSearchService } from "@/services/search/rawgSearchService.js"
import type { SearchResult } from "@/schemas/search/searchSchemas.js"

describe("Media refresh for steam games (via RAWG)", () => {
    let testUserId: string
    let systemUserId: string
    let gameTypeId: string

    beforeAll(async () => {
        const sysUser = await prisma.user.findUniqueOrThrow({ where: { username: "system" } })
        systemUserId = sysUser.id

        const user = await prisma.user.create({
            data: {
                username: "RefreshSteamUser",
                password: "Password123!",
                displayName: "Refresh Steam User",
            },
        })
        testUserId = user.id

        const gameType = await prisma.mediaType.findFirstOrThrow({ where: { name: "game" } })
        gameTypeId = gameType.id
    })

    afterAll(async () => {
        await prisma.userLogs.deleteMany({ where: { userId: testUserId } })
        await prisma.media.deleteMany({
            where: {
                provider: "steam",
                providerId: { in: ["steam-test-100", "steam-test-200", "steam-test-300"] },
            },
        })
        await prisma.user.deleteMany({ where: { id: testUserId } })
    })

    afterEach(() => {
        jest.restoreAllMocks()
    })

    test("steam media with rawg externalId calls getGame directly, updates imageUrl and genres, and preserves provider and avgPlaytimeHours", async () => {
        const media = await prisma.media.create({
            data: {
                title: "Hollow Knight",
                userId: systemUserId,
                mediaTypeId: gameTypeId,
                provider: "steam",
                providerId: "steam-test-100",
                imageUrl: "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/367520/library_600x900.jpg",
                details: { avgPlaytimeHours: 42.5 },
                externalIds: {
                    create: [
                        { provider: "steam", externalId: "steam-test-100" },
                        { provider: "rawg", externalId: "game-9767" },
                    ],
                },
            },
        })

        await prisma.userLogs.create({
            data: {
                userId: testUserId,
                mediaId: media.id,
                status: "in_progress",
            },
        })

        const searchSpy = jest.spyOn(rawgSearchService, "searchGamesRawg")
        const getGameSpy = jest.spyOn(rawgSearchService, "getGame").mockResolvedValue({
            mediaType: "game",
            title: "Hollow Knight",
            creator: "Team Cherry",
            year: "2017",
            releaseDate: "2017-02-24",
            description: "Forge your own path in Hollow Knight!",
            source: "rawg",
            sourceId: "game-9767",
            imageUrl: "https://media.rawg.io/media/games/4cf/4cfc6b7f1850590a4634b08bfab308ab.jpg",
            genres: ["Action", "Indie", "Platformer"],
            details: {
                avgPlaytimeHours: 15,
                metacritic: 87,
                score: 4.41,
                scoreScale: "rawg_5",
            },
        } as SearchResult)

        const refreshed = await mediaRefreshService.refreshMedia(testUserId, media.id)

        expect(searchSpy).not.toHaveBeenCalled()
        expect(getGameSpy).toHaveBeenCalledWith(9767, { userId: testUserId })
        expect(refreshed.provider).toBe("steam")
        expect(refreshed.providerId).toBe("steam-test-100")
        expect(refreshed.imageUrl).toBe("https://media.rawg.io/media/games/4cf/4cfc6b7f1850590a4634b08bfab308ab.jpg")
        expect(refreshed.genres).toEqual(expect.arrayContaining(["Action", "Indie", "Platformer"]))

        const fromDb = await prisma.media.findUniqueOrThrow({
            where: { id: media.id },
            include: { genres: { include: { genre: true } } },
        })
        expect(fromDb.provider).toBe("steam")
        expect(fromDb.providerId).toBe("steam-test-100")
        expect(fromDb.imageUrl).toBe("https://media.rawg.io/media/games/4cf/4cfc6b7f1850590a4634b08bfab308ab.jpg")
        expect((fromDb.details as Record<string, unknown>).avgPlaytimeHours).toBe(42.5)
        expect(fromDb.genres.map(g => g.genre.name)).toEqual(expect.arrayContaining(["Action", "Indie", "Platformer"]))
    })

    test("steam media without rawg externalId searches RAWG by title, calls getGame, updates imageUrl and genres, and records rawg externalId", async () => {
        const media = await prisma.media.create({
            data: {
                title: "Celeste",
                userId: systemUserId,
                mediaTypeId: gameTypeId,
                provider: "steam",
                providerId: "steam-test-200",
                details: { avgPlaytimeHours: 12.3 },
                externalIds: {
                    create: [{ provider: "steam", externalId: "steam-test-200" }],
                },
            },
        })

        await prisma.userLogs.create({
            data: {
                userId: testUserId,
                mediaId: media.id,
                status: "completed",
            },
        })

        const searchSpy = jest.spyOn(rawgSearchService, "searchGamesRawg").mockResolvedValue({
            results: [
                {
                    mediaType: "game",
                    title: "Celeste",
                    creator: null,
                    year: "2018",
                    description: null,
                    source: "rawg",
                    sourceId: "game-51325",
                    imageUrl: "https://media.rawg.io/media/games/celeste-search.jpg",
                } as SearchResult,
            ],
            nextStartIndex: null,
        })
        const getGameSpy = jest.spyOn(rawgSearchService, "getGame").mockResolvedValue({
            mediaType: "game",
            title: "Celeste",
            creator: "Maddy Makes Games",
            year: "2018",
            releaseDate: "2018-01-25",
            description: "Help Madeline survive her inner demons.",
            source: "rawg",
            sourceId: "game-51325",
            imageUrl: "https://media.rawg.io/media/games/celeste-full.jpg",
            genres: ["Adventure", "Platformer"],
            details: {
                metacritic: 92,
            },
        } as SearchResult)

        const refreshed = await mediaRefreshService.refreshMedia(testUserId, media.id)

        expect(searchSpy).toHaveBeenCalledWith(testUserId, "Celeste", 1)
        expect(getGameSpy).toHaveBeenCalledWith(51325, { userId: testUserId })
        expect(refreshed.provider).toBe("steam")
        expect(refreshed.providerId).toBe("steam-test-200")
        expect(refreshed.imageUrl).toBe("https://media.rawg.io/media/games/celeste-full.jpg")
        expect(refreshed.genres).toEqual(expect.arrayContaining(["Adventure", "Platformer"]))

        const fromDb = await prisma.media.findUniqueOrThrow({
            where: { id: media.id },
            include: { externalIds: true, genres: { include: { genre: true } } },
        })
        expect(fromDb.provider).toBe("steam")
        expect(fromDb.providerId).toBe("steam-test-200")
        expect((fromDb.details as Record<string, unknown>).avgPlaytimeHours).toBe(12.3)
        expect(fromDb.externalIds.some(e => e.provider === "rawg" && e.externalId === "game-51325")).toBe(true)
        expect(fromDb.genres.map(g => g.genre.name)).toEqual(expect.arrayContaining(["Adventure", "Platformer"]))
    })

    test("steam media with no RAWG match throws 404", async () => {
        const media = await prisma.media.create({
            data: {
                title: "Totally Obscure Unmatched Steam Game",
                userId: systemUserId,
                mediaTypeId: gameTypeId,
                provider: "steam",
                providerId: "steam-test-300",
                externalIds: {
                    create: [{ provider: "steam", externalId: "steam-test-300" }],
                },
            },
        })

        await prisma.userLogs.create({
            data: {
                userId: testUserId,
                mediaId: media.id,
                status: "wishlist",
            },
        })

        jest.spyOn(rawgSearchService, "searchGamesRawg").mockResolvedValue({
            results: [],
            nextStartIndex: null,
        })

        await expect(
            mediaRefreshService.refreshMedia(testUserId, media.id)
        ).rejects.toMatchObject({
            status: 404,
            message: "Couldn't find a matching game on RAWG",
        })
    })
})
