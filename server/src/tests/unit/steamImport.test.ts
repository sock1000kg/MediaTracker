import { jest } from "@jest/globals"
import { AppError } from "@/api/domain/error.js"
import { gameDetailsSchema } from "@/schemas/detailsSchemas.js"
import { addApiKeyForUser } from "@/repositories/apiKeyRepository.js"
import { encryptKey } from "@/utilities.js"
import { prisma } from "@/tests/jest.setup.js"
import {
    extractSteamIdentifier,
    mapSteamGameToImportItem,
    resolveSteamId,
    fetchSteamOwnedGames,
} from "@/services/imports/steamImportService.js"

describe("steamImportService", () => {
    let fetchSpy: jest.SpiedFunction<typeof globalThis.fetch>
    let testUserId: string

    beforeAll(async () => {
        const user = await prisma.user.create({
            data: {
                username: `steam_test_user_${Date.now()}`,
                password: "hashed-password",
            },
        })
        testUserId = user.id
        await addApiKeyForUser(testUserId, encryptKey("test-steam-key"), "steam")
    })

    afterAll(async () => {
        if (testUserId) {
            await prisma.user.deleteMany({ where: { id: testUserId } })
        }
    })

    beforeEach(() => {
        fetchSpy = jest.spyOn(globalThis, "fetch")
    })

    afterEach(() => {
        fetchSpy.mockRestore()
    })

    test("extractSteamIdentifier handles SteamID64, profile URL, vanity URL, and plain vanity name", () => {
        expect(extractSteamIdentifier("76561198000000001")).toEqual({
            kind: "steamid64",
            value: "76561198000000001",
        })
        expect(extractSteamIdentifier("  https://steamcommunity.com/profiles/76561198000000002/  ")).toEqual({
            kind: "steamid64",
            value: "76561198000000002",
        })
        expect(extractSteamIdentifier("https://steamcommunity.com/id/gabelogannewell?tab=all")).toEqual({
            kind: "vanity",
            value: "gabelogannewell",
        })
        expect(extractSteamIdentifier("some_vanity")).toEqual({
            kind: "vanity",
            value: "some_vanity",
        })
    })

    test("mapSteamGameToImportItem skips unplayed games when includeUnplayed is false and includes them as wishlist when true", () => {
        const unplayed = { appid: 440, name: "Team Fortress 2", playtime_forever: 0, rtime_last_played: 0 }

        expect(mapSteamGameToImportItem(unplayed, false)).toBeNull()

        const mapped = mapSteamGameToImportItem(unplayed, true)
        expect(mapped).not.toBeNull()
        expect(mapped!.mediaData.title).toBe("Team Fortress 2")
        expect(mapped!.mediaData.source).toBe("steam")
        expect(mapped!.mediaData.sourceId).toBe("440")
        expect(mapped!.mediaData.externalIds).toEqual([{ provider: "steam", id: "440" }])
        expect(mapped!.mediaData.imageUrl).toBe(
            "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/440/library_600x900.jpg"
        )
        expect(() => gameDetailsSchema.parse(mapped!.mediaData.details)).not.toThrow()
        expect(mapped!.mediaData.details).toEqual({ avgPlaytimeHours: null })
        expect(mapped!.logData.status).toBe("wishlist")
        expect(mapped!.entry).toBeNull()
    })

    test("mapSteamGameToImportItem maps played games to in progress with avgPlaytimeHours, cover URL, and startedAt", () => {
        const lastPlayedSec = Math.floor(Date.UTC(2025, 2, 15, 18, 30, 0) / 1000)
        const mapped = mapSteamGameToImportItem(
            {
                appid: 620,
                name: "Portal 2",
                playtime_forever: 755, // 12.583... hours -> 12.6
                rtime_last_played: lastPlayedSec,
            },
            false
        )

        expect(mapped).not.toBeNull()
        expect(mapped!.mediaData.title).toBe("Portal 2")
        expect(mapped!.mediaData.source).toBe("steam")
        expect(mapped!.mediaData.sourceId).toBe("620")
        expect(mapped!.mediaData.externalIds).toEqual([{ provider: "steam", id: "620" }])
        expect(mapped!.mediaData.imageUrl).toBe(
            "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/620/library_600x900.jpg"
        )
        expect(() => gameDetailsSchema.parse(mapped!.mediaData.details)).not.toThrow()
        expect(mapped!.mediaData.details).toEqual({ avgPlaytimeHours: 12.6 })
        expect(mapped!.logData.status).toBe("in progress")
        expect(mapped!.entry).toEqual({
            startedAt: new Date(Date.UTC(2025, 2, 15, 12)),
        })
    })

    test("resolveSteamId returns direct SteamID64 without calling fetch", async () => {
        const resolved = await resolveSteamId(testUserId, "76561198000000001")
        expect(resolved).toBe("76561198000000001")
        expect(fetchSpy).not.toHaveBeenCalled()
    })

    test("resolveSteamId resolves vanity names via providerFetch and throws 404 on unknown users", async () => {
        fetchSpy.mockResolvedValueOnce(
            new Response(JSON.stringify({ response: { success: 1, steamid: "76561198000000009" } }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            })
        )

        const resolved = await resolveSteamId(testUserId, "myvanity")
        expect(resolved).toBe("76561198000000009")
        expect(fetchSpy).toHaveBeenCalledTimes(1)
        const calledUrl = String(fetchSpy.mock.calls[0][0])
        expect(calledUrl).toContain("api.steampowered.com/ISteamUser/ResolveVanityURL/v0001/")
        expect(calledUrl).toContain("vanityurl=myvanity")
        expect(calledUrl).toContain("key=test-steam-key")

        fetchSpy.mockResolvedValueOnce(
            new Response(JSON.stringify({ response: { success: 42, message: "No match" } }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            })
        )

        const promise = resolveSteamId(testUserId, "nonexistent")
        await expect(promise).rejects.toBeInstanceOf(AppError)
        await expect(promise).rejects.toMatchObject({ status: 404, message: "Steam user not found" })
    })

    test("fetchSteamOwnedGames throws 404 when games array is missing or empty (private profile)", async () => {
        fetchSpy.mockResolvedValueOnce(
            new Response(JSON.stringify({ response: {} }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            })
        )

        const promiseMissing = fetchSteamOwnedGames(testUserId, "76561198000000001")
        await expect(promiseMissing).rejects.toBeInstanceOf(AppError)
        await expect(promiseMissing).rejects.toMatchObject({ status: 404 })

        fetchSpy.mockResolvedValueOnce(
            new Response(JSON.stringify({ response: { game_count: 0, games: [] } }), {
                status: 200,
                headers: { "Content-Type": "application/json" },
            })
        )

        const promiseEmpty = fetchSteamOwnedGames(testUserId, "76561198000000001")
        await expect(promiseEmpty).rejects.toBeInstanceOf(AppError)
        await expect(promiseEmpty).rejects.toMatchObject({ status: 404 })
    })
})
