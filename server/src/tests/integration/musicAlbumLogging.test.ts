import request from "supertest"
import { jest } from "@jest/globals"
import app from "@/app.js"
import { prisma } from "@/tests/jest.setup.js"
import {
    musicBrainzClient,
    buildMusicBrainzUrl,
    buildMusicBrainzReleaseGroupUrl,
    buildMusicBrainzRecordingUrl,
} from "@/services/search/musicBrainzClient.js"

describe("Music album logging and built links (M1, M2, M3)", () => {
    const username = "MusicAlbumUser"
    let token: string
    let userId: string

    beforeAll(async () => {
        await prisma.user.deleteMany({ where: { username } })
        const reg = await request(app).post("/auth/register").send({
            username,
            password: "StrongPass1!",
            displayName: username,
            registerKey: process.env.REGISTER_KEY,
        })
        const login = await request(app).post("/auth/login").send({
            username,
            password: "StrongPass1!",
        })
        token = login.body.accessToken
        userId = reg.body.user?.id || login.body.user?.id
    })

    afterEach(() => {
        jest.restoreAllMocks()
    })

    afterAll(async () => {
        await prisma.userLogs.deleteMany({ where: { userId } })
        await prisma.media.deleteMany({
            where: {
                OR: [
                    { provider: "musicbrainz", providerId: { in: ["rg-album-notags", "rg-mb-album-fail", "rg-mb-search-album-1"] } },
                ],
            },
        })
        await prisma.user.deleteMany({ where: { username } })
    })

    test("M1: with no MusicBrainz genres, stores none", async () => {
        const rgid = "rg-album-notags"
        jest.spyOn(musicBrainzClient, "getReleaseGroup").mockResolvedValue({
            id: rgid,
            title: "Album No MB Genres",
            "artist-credit": [{ name: "Some Artist" }],
            "primary-type": "Album",
            "secondary-types": [],
            "first-release-date": "2000-01-01",
            genres: [], // empty MB genres
        })

        const payload = {
            mediaData: {
                title: "Album No MB Genres",
                mediaType: "music",
                creator: "Some Artist",
                year: null,
                source: "musicbrainz",
                sourceId: rgid,
                imageUrl: null,
                subtype: "album",
                details: { mbReleaseGroupId: rgid },
            },
            logData: {
                status: "completed",
                rating: 80,
            },
        }

        const res = await request(app)
            .put("/media/media-log")
            .set("Authorization", `Bearer ${token}`)
            .send(payload)

        expect(res.statusCode).toBe(201)

        const saved = await prisma.media.findFirst({
            where: { provider: "musicbrainz", providerId: rgid },
            include: { genres: { include: { genre: true } } },
        })

        const genreNames = saved?.genres.map(g => g.genre.name)
        expect(genreNames).toEqual([])
    })

    test("M1: with MusicBrainz failing, logging still succeeds with the search result's data", async () => {
        const rgid = "rg-mb-album-fail"
        jest.spyOn(musicBrainzClient, "getReleaseGroup").mockRejectedValue(
            new Error("MusicBrainz timeout")
        )
        const payload = {
            mediaData: {
                title: "Fallback Album",
                mediaType: "music",
                creator: "Fallback Artist",
                year: 2010,
                source: "musicbrainz",
                sourceId: rgid,
                imageUrl: null,
                subtype: "album",
            },
            logData: {
                status: "wishlist",
            },
        }

        const res = await request(app)
            .put("/media/media-log")
            .set("Authorization", `Bearer ${token}`)
            .send(payload)

        expect(res.statusCode).toBe(201)

        const saved = await prisma.media.findFirst({
            where: { provider: "musicbrainz", providerId: rgid },
            include: { genres: { include: { genre: true } } },
        })

        expect(saved).not.toBeNull()
        expect(saved?.provider).toBe("musicbrainz")
        expect(saved?.providerId).toBe(rgid)
        expect(saved?.title).toBe("Fallback Album")
        expect(saved?.creator).toBe("Fallback Artist")
        const genreNames = saved?.genres.map(g => g.genre.name)
        expect(genreNames).toEqual([])
    })

    test("logging a source: musicbrainz album search result enriches from getReleaseGroup with no lastfm externalId", async () => {
        const rgid = "rg-mb-search-album-1"
        const getRgSpy = jest.spyOn(musicBrainzClient, "getReleaseGroup").mockResolvedValue({
            id: rgid,
            title: "Souvlaki",
            // Two credited artists: the stored creator keeps MusicBrainz's joinphrase, as search shows it
            "artist-credit": [{ name: "Slowdive", joinphrase: " & " }, { name: "Mojave 3" }],
            "primary-type": "Album",
            "secondary-types": [],
            "first-release-date": "1993-05-17",
            genres: [
                { name: "shoegaze", count: 10 },
                { name: "dream pop", count: 8 },
            ],
        })

        const res = await request(app)
            .put("/media/media-log")
            .set("Authorization", `Bearer ${token}`)
            .send({
                mediaData: {
                    title: "Souvlaki (search)",
                    mediaType: "music",
                    creator: "Slowdive (search)",
                    source: "musicbrainz",
                    sourceId: rgid,
                    imageUrl: `https://coverartarchive.org/release-group/${rgid}/front-250`,
                    subtype: "album",
                    details: { mbReleaseGroupId: rgid },
                },
                logData: { status: "completed" },
            })

        expect(res.statusCode).toBe(201)
        expect(getRgSpy).toHaveBeenCalledWith(rgid)

        const saved = await prisma.media.findFirstOrThrow({
            where: { provider: "musicbrainz", providerId: rgid },
            include: { externalIds: true, genres: { include: { genre: true } } },
        })
        expect(saved.provider).toBe("musicbrainz")
        expect(saved.providerId).toBe(rgid)
        expect(saved.title).toBe("Souvlaki")
        expect(saved.creator).toBe("Slowdive & Mojave 3")
        expect(saved.imageUrl).toBe(`https://coverartarchive.org/release-group/${rgid}/front-250`)
        expect(saved.year).toBe(1993)
        expect(saved.genres.map(g => g.genre.name)).toEqual(expect.arrayContaining(["shoegaze", "dream pop"]))
        expect(saved.externalIds.some(e => e.provider === "musicbrainz" && e.externalId === rgid)).toBe(true)
        expect(saved.externalIds.some(e => e.provider === "lastfm")).toBe(false)
    })

    test("M3: built link helpers produce correct URLs", () => {
        expect(buildMusicBrainzReleaseGroupUrl("rg-123")).toBe("https://musicbrainz.org/release-group/rg-123")
        expect(buildMusicBrainzRecordingUrl("rec-456")).toBe("https://musicbrainz.org/recording/rec-456")
        expect(buildMusicBrainzUrl("rel-789", "release")).toBe("https://musicbrainz.org/release/rel-789")
    })
})
