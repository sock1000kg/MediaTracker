import { jest } from "@jest/globals"
import prisma from "@/prismaClient.js"
import { encryptKey } from "@/utilities.js"
import {
    fetchListenBrainzRecent,
    fetchSteamRecent,
    fetchAniListRecent,
    getRecentActivity,
} from "@/services/activityFeedService.js"
import {
    listenBrainzLimiter,
    steamLimiter,
    anilistLimiter,
} from "@/services/search/rateLimiter.js"

const instantClock = {
    now: () => 1_700_000_000_000,
    sleep: async () => {},
}

function jsonResponse(body: unknown, status = 200): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
    })
}

const USER_ID = "018f0000-0000-7000-8000-000000000042"

describe("activityFeedService", () => {
    beforeEach(() => {
        jest.restoreAllMocks()
        jest.spyOn(prisma.mediaExternalId, "findMany").mockResolvedValue([])
        jest.spyOn(prisma.media, "findMany").mockResolvedValue([])
        listenBrainzLimiter.reset()
        steamLimiter.reset()
        anilistLimiter.reset()
        listenBrainzLimiter.setClock(instantClock)
        steamLimiter.setClock(instantClock)
        anilistLimiter.setClock(instantClock)
    })

    afterEach(() => {
        listenBrainzLimiter.reset()
        steamLimiter.reset()
        anilistLimiter.reset()
    })

    test("groups ListenBrainz listens by album with count and Cover Art Archive URL", async () => {
        const fetchSpy = jest.spyOn(global, "fetch").mockResolvedValueOnce(
            jsonResponse({
                payload: {
                    listens: [
                        {
                            listened_at: 1_700_000_200,
                            track_metadata: {
                                artist_name: "Radiohead",
                                release_name: "OK Computer",
                                track_name: "Airbag",
                                mbid_mapping: {
                                    release_group_mbid: "rg-ok-computer",
                                    release_mbid: "rel-ok-computer",
                                },
                            },
                        },
                        {
                            listened_at: 1_700_000_100,
                            track_metadata: {
                                artist_name: "Radiohead",
                                release_name: "OK Computer",
                                track_name: "Paranoid Android",
                                mbid_mapping: {
                                    release_group_mbid: "rg-ok-computer",
                                    release_mbid: "rel-ok-computer",
                                },
                            },
                        },
                        {
                            listened_at: 1_700_000_050,
                            track_metadata: {
                                artist_name: "Portishead",
                                track_name: "Glory Box",
                            },
                        },
                    ],
                },
            })
        )

        const items = await fetchListenBrainzRecent("alice")
        expect(fetchSpy).toHaveBeenCalledTimes(1)
        expect(fetchSpy.mock.calls[0][0]).toBe(
            "https://api.listenbrainz.org/1/user/alice/listens?count=50"
        )

        expect(items).toHaveLength(2)
        expect(items[0]).toMatchObject({
            id: "lb:rg-ok-computer",
            source: "listenbrainz",
            mediaType: "music",
            subtype: "album",
            title: "OK Computer",
            creator: "Radiohead",
            imageUrl: "https://coverartarchive.org/release-group/rg-ok-computer/front-250",
            externalId: { provider: "musicbrainz", id: "rg-ok-computer" },
            subtitle: "2 tracks · 2 listens",
            activityAt: new Date(1_700_000_200 * 1000).toISOString(),
            matchedLogId: null,
            mediaResult: {
                mediaType: "music",
                subtype: "album",
                title: "OK Computer",
                creator: "Radiohead",
                source: "musicbrainz",
                sourceId: "rg-ok-computer",
            },
        })
        expect(items[1]).toMatchObject({
            source: "listenbrainz",
            mediaType: "music",
            subtype: "track",
            title: "Glory Box",
            creator: "Portishead",
            externalId: null,
            subtitle: "1 listen",
            mediaResult: {
                mediaType: "music",
                subtype: "track",
                source: "musicbrainz",
                sourceId: "",
            },
        })
    })

    test("emits subtype track for single-track release and keeps cover art", async () => {
        jest.spyOn(global, "fetch").mockResolvedValueOnce(
            jsonResponse({
                payload: {
                    listens: [
                        {
                            listened_at: 1_700_000_300,
                            track_metadata: {
                                artist_name: "Claude Debussy",
                                release_name: "Clair de Lune",
                                track_name: "Clair de Lune",
                                mbid_mapping: {
                                    recording_mbid: "rec-clair-de-lune",
                                    caa_release_mbid: "caa-rel-clair",
                                    release_mbid: "rel-clair",
                                },
                            },
                        },
                        {
                            listened_at: 1_700_000_250,
                            track_metadata: {
                                artist_name: "Claude Debussy",
                                release_name: "Clair de Lune",
                                track_name: "Clair de Lune",
                                mbid_mapping: {
                                    recording_mbid: "rec-clair-de-lune",
                                    caa_release_mbid: "caa-rel-clair",
                                    release_mbid: "rel-clair",
                                },
                            },
                        },
                    ],
                },
            })
        )

        const items = await fetchListenBrainzRecent("alice")
        expect(items).toHaveLength(1)
        expect(items[0]).toMatchObject({
            id: "lb:rec-clair-de-lune",
            source: "listenbrainz",
            mediaType: "music",
            subtype: "track",
            title: "Clair de Lune",
            creator: "Claude Debussy",
            imageUrl: "https://coverartarchive.org/release/caa-rel-clair/front-250",
            externalId: { provider: "musicbrainz", id: "rec-clair-de-lune" },
            subtitle: "2 listens",
            alreadyLogged: false,
            matchedLogId: null,
            mediaResult: {
                mediaType: "music",
                subtype: "track",
                source: "musicbrainz",
                sourceId: "rec-clair-de-lune",
                externalIds: [{ provider: "musicbrainz", id: "rec-clair-de-lune" }],
            },
        })
    })

    test("never falls back to release_mbid as album sourceId when release_group_mbid is absent", async () => {
        jest.spyOn(global, "fetch").mockResolvedValueOnce(
            jsonResponse({
                payload: {
                    listens: [
                        {
                            listened_at: 1_700_000_300,
                            track_metadata: {
                                artist_name: "Radiohead",
                                release_name: "In Rainbows",
                                track_name: "15 Step",
                                mbid_mapping: {
                                    release_mbid: "rel-in-rainbows",
                                    caa_release_mbid: "caa-in-rainbows",
                                },
                            },
                        },
                        {
                            listened_at: 1_700_000_200,
                            track_metadata: {
                                artist_name: "Radiohead",
                                release_name: "In Rainbows",
                                track_name: "Bodysnatchers",
                                mbid_mapping: {
                                    release_mbid: "rel-in-rainbows",
                                    caa_release_mbid: "caa-in-rainbows",
                                },
                            },
                        },
                    ],
                },
            })
        )

        const items = await fetchListenBrainzRecent("alice")
        expect(items).toHaveLength(1)
        expect(items[0]).toMatchObject({
            subtype: "album",
            title: "In Rainbows",
            subtitle: "2 tracks · 2 listens",
            externalId: null,
            imageUrl: "https://coverartarchive.org/release/caa-in-rainbows/front-250",
            mediaResult: {
                mediaType: "music",
                subtype: "album",
                source: "musicbrainz",
                sourceId: "",
            },
        })
        expect(items[0].mediaResult.externalIds).toBeUndefined()
    })

    test("picks the most frequent release_name and artist_name when a grouped album has a guest-track newest listen", async () => {
        jest.spyOn(global, "fetch").mockResolvedValueOnce(
            jsonResponse({
                payload: {
                    listens: [
                        {
                            listened_at: 1_700_000_500,
                            track_metadata: {
                                artist_name: "meganeko",
                                release_name: "The Cyber Grind",
                                track_name: "The Cyber Grind",
                                mbid_mapping: { release_mbid: "rel-ultrakill" },
                            },
                        },
                        {
                            listened_at: 1_700_000_400,
                            track_metadata: {
                                artist_name: "Heaven Pierce Her",
                                release_name: "ULTRAKILL: Infinite Hyperdeath",
                                track_name: "Into the Fire",
                                mbid_mapping: { release_mbid: "rel-ultrakill" },
                            },
                        },
                        {
                            listened_at: 1_700_000_300,
                            track_metadata: {
                                artist_name: "Heaven Pierce Her",
                                release_name: "ULTRAKILL: Infinite Hyperdeath",
                                track_name: "Unstoppable Force",
                                mbid_mapping: { release_mbid: "rel-ultrakill" },
                            },
                        },
                    ],
                },
            })
        )

        const items = await fetchListenBrainzRecent("alice")
        expect(items).toHaveLength(1)
        expect(items[0]).toMatchObject({
            subtype: "album",
            title: "ULTRAKILL: Infinite Hyperdeath",
            creator: "Heaven Pierce Her",
            subtitle: "3 tracks · 3 listens",
        })
    })

    test("getRecentActivity matches alreadyLogged by subtype and sets matchedLogId", async () => {
        jest.spyOn(prisma.user, "findUnique").mockResolvedValue({
            preferences: {
                handles: {
                    listenbrainz: "alice",
                },
            },
        } as never)
        jest.spyOn(prisma.userLogs, "findMany").mockResolvedValue([
            {
                id: "log-clair-track",
                media: {
                    title: "Clair de Lune",
                    subtype: "track",
                    provider: "musicbrainz",
                    providerId: null,
                    mediaType: { name: "music" },
                    externalIds: [],
                },
            },
        ] as never)

        jest.spyOn(global, "fetch").mockResolvedValueOnce(
            jsonResponse({
                payload: {
                    listens: [
                        // Album titled "Clair de Lune" with 2 distinct tracks -> must NOT match track log
                        {
                            listened_at: 1_700_000_500,
                            track_metadata: {
                                artist_name: "Claude Debussy",
                                release_name: "Clair de Lune",
                                track_name: "Movement I",
                            },
                        },
                        {
                            listened_at: 1_700_000_450,
                            track_metadata: {
                                artist_name: "Claude Debussy",
                                release_name: "Clair de Lune",
                                track_name: "Movement II",
                            },
                        },
                        // Track titled "Clair de Lune" -> MUST match track log
                        {
                            listened_at: 1_700_000_300,
                            track_metadata: {
                                artist_name: "Claude Debussy",
                                track_name: "Clair de Lune",
                            },
                        },
                    ],
                },
            })
        )

        const result = await getRecentActivity(USER_ID)
        expect(result.items).toHaveLength(2)

        const albumItem = result.items.find((i) => i.subtype === "album")!
        const trackItem = result.items.find((i) => i.subtype === "track")!

        expect(albumItem.title).toBe("Clair de Lune")
        expect(albumItem.alreadyLogged).toBe(false)
        expect(albumItem.matchedLogId).toBeNull()

        expect(trackItem.title).toBe("Clair de Lune")
        expect(trackItem.alreadyLogged).toBe(true)
        expect(trackItem.matchedLogId).toBe("log-clair-track")
    })

    test("maps Steam recently played games", async () => {
        jest.spyOn(prisma.userAPIKey, "findFirst").mockResolvedValue({
            id: "key-1",
            userId: USER_ID,
            service: "steam",
            key: encryptKey("test-steam-api-key"),
            created_at: new Date(),
        })

        const fetchSpy = jest.spyOn(global, "fetch").mockResolvedValueOnce(
            jsonResponse({
                response: {
                    total_count: 1,
                    games: [
                        { appid: 620, name: "Portal 2", playtime_2weeks: 192 },
                    ],
                },
            })
        )

        const items = await fetchSteamRecent(USER_ID, "76561198000000000")
        expect(fetchSpy).toHaveBeenCalledTimes(1)
        const calledUrl = String(fetchSpy.mock.calls[0][0])
        expect(calledUrl).toContain("GetRecentlyPlayedGames")
        expect(calledUrl).toContain("steamid=76561198000000000")
        expect(calledUrl).toContain("key=test-steam-api-key")

        expect(items).toHaveLength(1)
        expect(items[0]).toMatchObject({
            id: "steam:620",
            source: "steam",
            mediaType: "game",
            title: "Portal 2",
            imageUrl: "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/library_600x900.jpg",
            externalId: { provider: "steam", id: "620" },
            subtitle: "3.2h past 2 weeks",
            mediaResult: {
                mediaType: "game",
                source: "steam",
                sourceId: "620",
            },
        })
    })

    test("maps AniList recent anime and manga updates", async () => {
        jest.spyOn(global, "fetch").mockResolvedValueOnce(
            jsonResponse({
                data: {
                    Page: {
                        mediaList: [
                            {
                                updatedAt: 1_700_000_500,
                                progress: 8,
                                status: "CURRENT",
                                media: {
                                    id: 154587,
                                    type: "ANIME",
                                    title: { english: "Frieren", romaji: "Sousou no Frieren" },
                                    seasonYear: 2023,
                                    startDate: { year: 2023 },
                                    coverImage: { large: "https://s4.anilist.co/frieren.jpg" },
                                },
                            },
                            {
                                updatedAt: 1_700_000_400,
                                progress: 42,
                                status: "CURRENT",
                                media: {
                                    id: 105398,
                                    type: "MANGA",
                                    title: { english: null, romaji: "Vagabond" },
                                    seasonYear: null,
                                    startDate: { year: 1998 },
                                    coverImage: { large: "https://s4.anilist.co/vagabond.jpg" },
                                },
                            },
                        ],
                    },
                },
            })
        )

        const items = await fetchAniListRecent("alice")
        expect(items).toHaveLength(2)
        expect(items[0]).toMatchObject({
            id: "anilist:anime-154587",
            source: "anilist",
            mediaType: "anime",
            title: "Frieren",
            year: "2023",
            imageUrl: "https://s4.anilist.co/frieren.jpg",
            externalId: { provider: "anilist", id: "anime-154587" },
            subtitle: "Ep 8 · Watching",
        })
        expect(items[1]).toMatchObject({
            id: "anilist:manga-105398",
            source: "anilist",
            mediaType: "manga",
            title: "Vagabond",
            year: "1998",
            externalId: { provider: "anilist", id: "manga-105398" },
            subtitle: "Ch 42 · Reading",
        })
    })

    test("getRecentActivity reports missing_key for Steam without failing other sources and deduplicates logged items", async () => {
        jest.spyOn(prisma.user, "findUnique").mockResolvedValue({
            preferences: {
                handles: {
                    steam: "76561198000000000",
                    anilist: "alice",
                    listenbrainz: "alice",
                },
            },
        } as never)
        jest.spyOn(prisma.userAPIKey, "findFirst").mockResolvedValue(null)
        jest.spyOn(prisma.userLogs, "findMany").mockResolvedValue([
            {
                id: "log-frieren",
                media: {
                    title: "Some Other Title",
                    subtype: null,
                    provider: "anilist",
                    providerId: "anime-154587",
                    mediaType: { name: "anime" },
                    externalIds: [{ provider: "anilist", externalId: "anime-154587" }],
                },
            },
            {
                id: "log-ok-computer",
                media: {
                    title: "OK Computer",
                    subtype: "track",
                    provider: "openlibrary",
                    providerId: null,
                    mediaType: { name: "music" },
                    externalIds: [],
                },
            },
        ] as never)

        jest.spyOn(global, "fetch").mockImplementation(async (input) => {
            const url = String(input)
            if (url.includes("anilist.co")) {
                return jsonResponse({
                    data: {
                        Page: {
                            mediaList: [
                                {
                                    updatedAt: 1_700_000_500,
                                    progress: 8,
                                    status: "CURRENT",
                                    media: {
                                        id: 154587,
                                        type: "ANIME",
                                        title: { english: "Frieren", romaji: "Sousou no Frieren" },
                                        seasonYear: 2023,
                                        coverImage: { large: null },
                                    },
                                },
                                {
                                    updatedAt: 1_700_000_300,
                                    progress: 1,
                                    status: "CURRENT",
                                    media: {
                                        id: 999,
                                        type: "ANIME",
                                        title: { english: "New Show", romaji: "New Show" },
                                        seasonYear: 2026,
                                        coverImage: { large: null },
                                    },
                                },
                            ],
                        },
                    },
                })
            }
            if (url.includes("listenbrainz.org")) {
                return jsonResponse({
                    payload: {
                        listens: [
                            {
                                listened_at: 1_700_000_400,
                                track_metadata: {
                                    artist_name: "Radiohead",
                                    release_name: "OK Computer",
                                },
                            },
                        ],
                    },
                })
            }
            throw new Error(`Unexpected URL: ${url}`)
        })

        const result = await getRecentActivity(USER_ID)
        expect(result.sources).toEqual({
            listenbrainz: { configured: true, status: "ok" },
            steam: {
                configured: true,
                status: "missing_key",
                error: "Add a Steam API key in Settings → API Keys",
            },
            anilist: { configured: true, status: "ok" },
        })

        expect(result.items.map((i) => i.id)).toEqual([
            "anilist:anime-154587",
            "lb:ok-computer-radiohead",
            "anilist:anime-999",
        ])
        expect(result.items[0].alreadyLogged).toBe(true) // matched by externalId
        expect(result.items[0].matchedLogId).toBe("log-frieren")
        expect(result.items[1].alreadyLogged).toBe(true) // matched by (mediaType, subtype, normalized title)
        expect(result.items[1].matchedLogId).toBe("log-ok-computer")
        expect(result.items[2].alreadyLogged).toBe(false)
        expect(result.items[2].matchedLogId).toBeNull()
    })

    test("getRecentActivity isolates upstream 503 failure on one source", async () => {
        jest.spyOn(prisma.user, "findUnique").mockResolvedValue({
            preferences: {
                handles: {
                    listenbrainz: "alice",
                    anilist: "alice",
                },
            },
        } as never)
        jest.spyOn(prisma.userLogs, "findMany").mockResolvedValue([] as never)

        jest.spyOn(global, "fetch").mockImplementation(async (input) => {
            const url = String(input)
            if (url.includes("listenbrainz.org")) {
                return jsonResponse({ error: "Service unavailable" }, 503)
            }
            if (url.includes("anilist.co")) {
                return jsonResponse({
                    data: {
                        Page: {
                            mediaList: [
                                {
                                    updatedAt: 1_700_000_500,
                                    progress: 3,
                                    status: "CURRENT",
                                    media: {
                                        id: 1,
                                        type: "ANIME",
                                        title: { english: "Healthy Show", romaji: "Healthy Show" },
                                        seasonYear: 2025,
                                        coverImage: { large: null },
                                    },
                                },
                            ],
                        },
                    },
                })
            }
            throw new Error(`Unexpected URL: ${url}`)
        })

        const result = await getRecentActivity(USER_ID)
        expect(result.sources.listenbrainz.configured).toBe(true)
        expect(result.sources.listenbrainz.status).toBe("error")
        expect(result.sources.anilist).toEqual({ configured: true, status: "ok" })
        expect(result.sources.steam).toEqual({ configured: false, status: "unconfigured" })
        expect(result.items).toHaveLength(1)
        expect(result.items[0].title).toBe("Healthy Show")
    })

    test("getRecentActivity deduplicates AniList items against MAL-imported logs via idMal", async () => {
        jest.spyOn(prisma.user, "findUnique").mockResolvedValue({
            preferences: {
                handles: {
                    anilist: "alice",
                },
            },
        } as never)
        jest.spyOn(prisma.userLogs, "findMany").mockResolvedValue([
            {
                id: "log-mal-5114",
                media: {
                    title: "Hagane no Renkinjutsushi: Fullmetal Alchemist",
                    subtype: null,
                    provider: "mal",
                    providerId: "5114",
                    mediaType: { name: "anime" },
                    externalIds: [{ provider: "mal", externalId: "5114" }],
                },
            },
        ] as never)

        jest.spyOn(global, "fetch").mockResolvedValueOnce(
            jsonResponse({
                data: {
                    Page: {
                        mediaList: [
                            {
                                updatedAt: 1_700_000_600,
                                progress: 64,
                                status: "COMPLETED",
                                media: {
                                    id: 5114,
                                    idMal: 5114,
                                    type: "ANIME",
                                    title: {
                                        english: "Fullmetal Alchemist: Brotherhood",
                                        romaji: "Hagane no Renkinjutsushi: FULLMETAL ALCHEMIST",
                                    },
                                    seasonYear: 2009,
                                    coverImage: { large: null },
                                },
                            },
                        ],
                    },
                },
            })
        )

        const result = await getRecentActivity(USER_ID)
        expect(result.items).toHaveLength(1)
        expect(result.items[0].mediaResult.externalIds).toEqual([
            { provider: "anilist", id: "anime-5114" },
            { provider: "anilist", id: "5114" },
            { provider: "mal", id: "5114" },
        ])
        expect(result.items[0].alreadyLogged).toBe(true)
        expect(result.items[0].matchedLogId).toBe("log-mal-5114")
    })

    test("getRecentActivity returns empty items and unconfigured statuses when no handles set", async () => {
        jest.spyOn(prisma.user, "findUnique").mockResolvedValue({
            preferences: {},
        } as never)

        const result = await getRecentActivity(USER_ID)
        expect(result.items).toEqual([])
        expect(result.sources).toEqual({
            listenbrainz: { configured: false, status: "unconfigured" },
            steam: { configured: false, status: "unconfigured" },
            anilist: { configured: false, status: "unconfigured" },
        })
    })

    test("getRecentActivity prefers matched log media title and non-null imageUrl", async () => {
        jest.spyOn(prisma.user, "findUnique").mockResolvedValue({
            preferences: {
                handles: {
                    steam: "76561198000000000",
                },
            },
        } as never)
        jest.spyOn(prisma.userAPIKey, "findFirst").mockResolvedValue({
            id: "key-1",
            userId: USER_ID,
            service: "steam",
            key: encryptKey("test-steam-api-key"),
            created_at: new Date(),
        })
        jest.spyOn(prisma.userLogs, "findMany").mockResolvedValue([
            {
                id: "log-peak-rawg",
                media: {
                    title: "PEAK.",
                    imageUrl: "https://media.rawg.io/media/games/peak-cover.jpg",
                    subtype: null,
                    provider: "rawg",
                    providerId: "99999",
                    mediaType: { name: "game" },
                    externalIds: [{ provider: "steam", externalId: "3527290" }],
                },
            },
            {
                id: "log-no-cover",
                media: {
                    title: "Portal 2 (Custom)",
                    imageUrl: null,
                    subtype: null,
                    provider: "steam",
                    providerId: "620",
                    mediaType: { name: "game" },
                    externalIds: [],
                },
            },
        ] as never)

        jest.spyOn(global, "fetch").mockResolvedValueOnce(
            jsonResponse({
                response: {
                    total_count: 2,
                    games: [
                        { appid: 3527290, name: "PEAK", playtime_2weeks: 120 },
                        { appid: 620, name: "Portal 2", playtime_2weeks: 60 },
                    ],
                },
            })
        )

        const result = await getRecentActivity(USER_ID)
        expect(result.items).toHaveLength(2)

        const peak = result.items.find((i) => i.id === "steam:3527290")!
        expect(peak.alreadyLogged).toBe(true)
        expect(peak.matchedLogId).toBe("log-peak-rawg")
        expect(peak.title).toBe("PEAK.")
        expect(peak.imageUrl).toBe("https://media.rawg.io/media/games/peak-cover.jpg")

        const portal = result.items.find((i) => i.id === "steam:620")!
        expect(portal.alreadyLogged).toBe(true)
        expect(portal.matchedLogId).toBe("log-no-cover")
        expect(portal.title).toBe("Portal 2 (Custom)")
        expect(portal.imageUrl).toBe("https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/library_600x900.jpg")
    })

    test("getRecentActivity enriches unlogged items from shared catalog MediaExternalId matches", async () => {
        jest.spyOn(prisma.user, "findUnique").mockResolvedValueOnce({
            preferences: { handles: { steam: "76561198000000001" } },
        } as never)
        jest.spyOn(prisma.userAPIKey, "findFirst").mockResolvedValueOnce({
            id: "key-1",
            userId: USER_ID,
            service: "steam",
            key: encryptKey("steam-key-123"),
            created_at: new Date(),
        })
        jest.spyOn(prisma.userLogs, "findMany").mockResolvedValueOnce([] as never)
        jest.spyOn(prisma.mediaExternalId, "findMany").mockResolvedValueOnce([
            {
                provider: "steam",
                externalId: "3527290",
                media: {
                    id: "media-peak-rawg",
                    title: "PEAK.",
                    imageUrl: "https://media.rawg.io/media/games/peak-cover.jpg",
                    provider: "rawg",
                    providerId: "game-1000",
                },
            },
        ] as never)

        jest.spyOn(global, "fetch").mockResolvedValueOnce(
            jsonResponse({
                response: {
                    total_count: 1,
                    games: [{ appid: 3527290, name: "PEAK", playtime_2weeks: 120, playtime_forever: 240 }],
                },
            })
        )

        const result = await getRecentActivity(USER_ID)
        expect(result.items).toHaveLength(1)
        expect(result.items[0]).toMatchObject({
            id: "steam:3527290",
            alreadyLogged: false,
            matchedLogId: null,
            title: "PEAK.",
            imageUrl: "https://media.rawg.io/media/games/peak-cover.jpg",
            initialPlaytimeMinutes: 240,
        })
    })
})
