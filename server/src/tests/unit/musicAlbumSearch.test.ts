import { jest } from "@jest/globals"
import { musicBrainzSearchService } from "@/services/search/musicBrainzSearchService.js"
import { musicBrainzClient } from "@/services/search/musicBrainzClient.js"
import { musicSearchQuerySchema } from "@/schemas/search/musicSchemas.js"
import { LIMITS } from "@/config/limits.js"
import { AppError } from "@/api/domain/error.js"

describe("MusicBrainz album and track search", () => {
    afterEach(() => {
        jest.restoreAllMocks()
        musicBrainzClient.limiter.reset()
    })

    test("searchAlbums maps release-group results to MusicBrainz SearchResult", async () => {
        jest.spyOn(musicBrainzClient, "fetchJson").mockResolvedValue({
            count: 2,
            "release-groups": [
                {
                    id: "rg-carrie-123",
                    title: "Carrie & Lowell",
                    "primary-type": "EP",
                    "secondary-types": ["Compilation"],
                    "first-release-date": "2015-03-31",
                    "artist-credit": [{ name: "Sufjan Stevens" }],
                },
                {
                    id: "rg-collab-456",
                    title: "Collab Album",
                    "primary-type": "Album",
                    "first-release-date": "2020",
                    "artist-credit": [
                        { name: "Artist A", joinphrase: " & " },
                        { name: "Artist B" },
                    ],
                },
            ],
        })

        const { results, nextStartIndex } = await musicBrainzSearchService.searchAlbums("carrie", 1)

        expect(results).toHaveLength(2)
        expect(nextStartIndex).toBeNull()
        expect(results[0]).toMatchObject({
            mediaType: "music",
            subtype: "album",
            title: "Carrie & Lowell",
            creator: "Sufjan Stevens",
            creators: [{ name: "Sufjan Stevens", role: "artist" }],
            year: "2015",
            source: "musicbrainz",
            sourceId: "rg-carrie-123",
            imageUrl: "https://coverartarchive.org/release-group/rg-carrie-123/front-250",
            details: { mbReleaseGroupId: "rg-carrie-123", format: "EP", formatTags: ["Compilation"] },
            externalIds: [{ provider: "musicbrainz", id: "rg-carrie-123" }],
        })
        expect(results[1].creator).toBe("Artist A & Artist B")
        expect(results[1].year).toBe("2020")
    })

    test("searchAlbums excludes singles via Lucene query", async () => {
        const fetchSpy = jest.spyOn(musicBrainzClient, "fetchJson").mockResolvedValue({
            count: 0,
            "release-groups": [],
        })

        await musicBrainzSearchService.searchAlbums("carrie", 1)

        const requestedUrl = new URL(fetchSpy.mock.calls[0][0])
        expect(requestedUrl.searchParams.get("query")).toMatch(/AND NOT primarytype:single$/)
    })

    test("searchTracks picks plain official Album over compilation or live release and maps durationSec", async () => {
        jest.spyOn(musicBrainzClient, "fetchJson").mockResolvedValue({
            count: 1,
            recordings: [
                {
                    id: "rec-alison-1",
                    title: "Alison",
                    length: 231400,
                    "first-release-date": "1993-05-17",
                    "artist-credit": [{ name: "Slowdive" }],
                    releases: [
                        {
                            id: "rel-comp",
                            status: "Official",
                            "release-group": {
                                id: "rg-comp",
                                "primary-type": "Album",
                                "secondary-types": ["Compilation"],
                            },
                        },
                        {
                            id: "rel-live",
                            status: "Official",
                            "release-group": {
                                id: "rg-live",
                                "primary-type": "Album",
                                "secondary-types": ["Live"],
                            },
                        },
                        {
                            id: "rel-bootleg",
                            status: "Bootleg",
                            "release-group": {
                                id: "rg-bootleg",
                                "primary-type": "Album",
                            },
                        },
                        {
                            id: "rel-studio",
                            status: "Official",
                            "release-group": {
                                id: "rg-souvlaki",
                                "primary-type": "Album",
                                "secondary-types": [],
                            },
                        },
                    ],
                },
            ],
        })

        const { results, nextStartIndex } = await musicBrainzSearchService.searchTracks("alison", 1)

        expect(results).toHaveLength(1)
        expect(nextStartIndex).toBeNull()
        expect(results[0]).toMatchObject({
            mediaType: "music",
            subtype: "track",
            title: "Alison",
            creator: "Slowdive",
            year: "1993",
            source: "musicbrainz",
            sourceId: "rec-alison-1",
            imageUrl: "https://coverartarchive.org/release-group/rg-souvlaki/front-250",
            details: {
                durationSec: 231,
                mbReleaseGroupId: "rg-souvlaki",
            },
            externalIds: [{ provider: "musicbrainz", id: "rec-alison-1" }],
        })
    })

    test("nextStartIndex is page + 1 when count says more exist and null on last page", async () => {
        const pageItems = Array.from({ length: 25 }, (_, i) => ({
            id: `rg-${i}`,
            title: `Album ${i}`,
        }))

        const fetchSpy = jest.spyOn(musicBrainzClient, "fetchJson")
            .mockResolvedValueOnce({ count: 30, "release-groups": pageItems })
            .mockResolvedValueOnce({ count: 30, "release-groups": pageItems.slice(0, 5) })

        const page1 = await musicBrainzSearchService.searchAlbums("test", 1)
        expect(page1.nextStartIndex).toBe(2)

        const page2 = await musicBrainzSearchService.searchAlbums("test", 2)
        expect(page2.nextStartIndex).toBeNull()
        expect(fetchSpy).toHaveBeenCalledTimes(2)
    })

    test("MusicBrainz failure throws AppError 502", async () => {
        jest.spyOn(console, "warn").mockImplementation(() => {})
        jest.spyOn(musicBrainzClient, "fetchJson").mockRejectedValue(new Error("network down"))

        await expect(musicBrainzSearchService.searchAlbums("loveless", 1)).rejects.toMatchObject({
            status: 502,
        })
        await expect(musicBrainzSearchService.searchTracks("alison", 1)).rejects.toBeInstanceOf(AppError)
    })
})

describe("musicSearchQuerySchema", () => {
    test("accepts valid q and page and defaults page to 1", () => {
        expect(musicSearchQuerySchema.safeParse({ q: "  loveless  ", page: "2" })).toMatchObject({
            success: true,
            data: { q: "loveless", page: 2 },
        })
        expect(musicSearchQuerySchema.safeParse({ q: "alison" })).toMatchObject({
            success: true,
            data: { q: "alison", page: 1 },
        })
        expect(musicSearchQuerySchema.safeParse({ q: "alison", page: "" })).toMatchObject({
            success: true,
            data: { q: "alison", page: 1 },
        })
    })

    test("rejects page=0, negative page, missing/empty q, and oversized q", () => {
        expect(musicSearchQuerySchema.safeParse({ q: "alison", page: "0" }).success).toBe(false)
        expect(musicSearchQuerySchema.safeParse({ q: "alison", page: "-5" }).success).toBe(false)
        expect(musicSearchQuerySchema.safeParse({ q: "" }).success).toBe(false)
        expect(musicSearchQuerySchema.safeParse({ q: "   " }).success).toBe(false)
        expect(musicSearchQuerySchema.safeParse({}).success).toBe(false)
        expect(musicSearchQuerySchema.safeParse({ q: "a".repeat(LIMITS.search.queryMaxLength + 1) }).success).toBe(false)
    })
})
