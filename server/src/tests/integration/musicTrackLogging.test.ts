import crypto from "node:crypto"
import request from "supertest"
import { jest } from "@jest/globals"
import app from "@/app.js"
import { prisma } from "@/tests/jest.setup.js"
import { musicBrainzClient } from "@/services/search/musicBrainzClient.js"

describe("Music track cover logging", () => {
    const username = "MusicTrackLogUser"
    let token: string
    let userId: string
    const createdProviderIds: string[] = []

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

    afterAll(async () => {
        await prisma.userLogs.deleteMany({ where: { userId } })
        await prisma.media.deleteMany({
            where: {
                OR: [
                    { providerId: { in: createdProviderIds } },
                    { providerId: "rg-mb-parent-track-test" },
                    { providerId: "rec-mb-child-track-test" },
                ],
            },
        })
        await prisma.user.deleteMany({ where: { username } })
    })

    afterEach(() => {
        jest.restoreAllMocks()
    })

    test("a track logged from a tracklist keeps the album cover without recording search", async () => {
        const resolveSpy = jest.spyOn(musicBrainzClient, "resolveTrackCover")
        jest.spyOn(musicBrainzClient, "getReleaseGroup").mockResolvedValue(null)

        const trackId = crypto.randomUUID()
        const albumId = crypto.randomUUID()
        createdProviderIds.push(trackId, albumId)

        const albumCoverUrl = "https://coverartarchive.org/release-group/rg-album-parent/front-250"
        const payload = {
            mediaData: {
                title: "Track From Tracklist",
                mediaType: "music",
                creator: "Album Artist",
                source: "musicbrainz",
                sourceId: trackId,
                imageUrl: null,
                subtype: "track",
                details: { trackNumber: 1 },
            },
            parent: {
                title: "Parent Album",
                creator: "Album Artist",
                source: "musicbrainz",
                sourceId: albumId,
                imageUrl: albumCoverUrl,
                subtype: "album",
            },
            logData: {
                status: "completed",
                rating: 90,
            },
        }

        const res = await request(app)
            .put("/media/media-log")
            .set("Authorization", `Bearer ${token}`)
            .send(payload)

        expect(res.statusCode).toBe(201)

        // Recording search must NOT be called because it was logged from a tracklist
        expect(resolveSpy).not.toHaveBeenCalled()

        const savedTrack = await prisma.media.findFirst({
            where: { provider: "musicbrainz", providerId: trackId },
        })

        expect(savedTrack).not.toBeNull()
        expect(savedTrack?.imageUrl).toBe(albumCoverUrl)
    })

    test("logging a source: musicbrainz track with details.mbReleaseGroupId links it to existing album as parent", async () => {
        const albumRgid = "rg-mb-parent-track-test"
        jest.spyOn(musicBrainzClient, "getReleaseGroup").mockResolvedValue({
            id: albumRgid,
            title: "Parent MB Album",
            "artist-credit": [{ name: "Parent MB Artist" }],
            "primary-type": "Album",
            "secondary-types": [],
            genres: [],
        })

        // First log the album
        const albumRes = await request(app)
            .put("/media/media-log")
            .set("Authorization", `Bearer ${token}`)
            .send({
                mediaData: {
                    title: "Parent MB Album",
                    mediaType: "music",
                    creator: "Parent MB Artist",
                    source: "musicbrainz",
                    sourceId: albumRgid,
                    imageUrl: `https://coverartarchive.org/release-group/${albumRgid}/front-250`,
                    subtype: "album",
                    details: { mbReleaseGroupId: albumRgid },
                },
                logData: { status: "completed" },
            })
        expect(albumRes.statusCode).toBe(201)

        const parentAlbum = await prisma.media.findFirstOrThrow({
            where: { provider: "musicbrainz", providerId: albumRgid },
        })

        const resolveCoverSpy = jest.spyOn(musicBrainzClient, "resolveTrackCover")
        const trackRes = await request(app)
            .put("/media/media-log")
            .set("Authorization", `Bearer ${token}`)
            .send({
                mediaData: {
                    title: "Child MB Track",
                    mediaType: "music",
                    creator: "Parent MB Artist",
                    source: "musicbrainz",
                    sourceId: "rec-mb-child-track-test",
                    imageUrl: `https://coverartarchive.org/release-group/${albumRgid}/front-250`,
                    subtype: "track",
                    details: { durationSec: 210, mbReleaseGroupId: albumRgid },
                },
                logData: { status: "completed", rating: 88 },
            })
        expect(trackRes.statusCode).toBe(201)
        expect(resolveCoverSpy).not.toHaveBeenCalled()

        const savedTrack = await prisma.media.findFirstOrThrow({
            where: { provider: "musicbrainz", providerId: "rec-mb-child-track-test" },
            include: { externalIds: true },
        })
        expect(savedTrack.parentId).toBe(parentAlbum.id)
        expect(savedTrack.subtype).toBe("track")
        expect(savedTrack.syncedAt).toBeTruthy()
        expect(savedTrack.syncCheckedAt).toBeTruthy()
        expect(savedTrack.externalIds.some(e => e.externalId === albumRgid)).toBe(false)
        expect((savedTrack.details as Record<string, unknown> | null)?.mbReleaseGroupId).toBeUndefined()
    })

    test("logging a MusicBrainz track first, then its album, stores two rows", async () => {
        const recordingId = crypto.randomUUID()
        const releaseGroupId = crypto.randomUUID()
        createdProviderIds.push(recordingId, releaseGroupId)

        const trackRes = await request(app)
            .put("/media/media-log")
            .set("Authorization", `Bearer ${token}`)
            .send({
                mediaData: {
                    title: "Track Before Album",
                    mediaType: "music",
                    creator: "Order Artist",
                    source: "musicbrainz",
                    sourceId: recordingId,
                    imageUrl: null,
                    subtype: "track",
                    details: { durationSec: 200, mbReleaseGroupId: releaseGroupId },
                },
                logData: { status: "completed", rating: 82 },
            })
        expect(trackRes.statusCode).toBe(201)

        jest.spyOn(musicBrainzClient, "getReleaseGroup").mockResolvedValue({
            id: releaseGroupId,
            title: "Album Logged Second",
            "artist-credit": [{ name: "Order Artist" }],
            "primary-type": "Album",
            "secondary-types": [],
            genres: [],
        })

        const albumRes = await request(app)
            .put("/media/media-log")
            .set("Authorization", `Bearer ${token}`)
            .send({
                mediaData: {
                    title: "Album Logged Second",
                    mediaType: "music",
                    creator: "Order Artist",
                    source: "musicbrainz",
                    sourceId: releaseGroupId,
                    imageUrl: null,
                    subtype: "album",
                    details: { mbReleaseGroupId: releaseGroupId },
                },
                logData: { status: "completed", rating: 90 },
            })
        expect(albumRes.statusCode).toBe(201)
        expect(albumRes.body.media.id).not.toBe(trackRes.body.media.id)

        const albumRow = await prisma.media.findUniqueOrThrow({
            where: { id: albumRes.body.media.id },
        })
        expect(albumRow.provider).toBe("musicbrainz")
        expect(albumRow.providerId).toBe(releaseGroupId)

        const trackRow = await prisma.media.findUniqueOrThrow({
            where: { id: trackRes.body.media.id },
            include: { externalIds: true },
        })
        expect(trackRow.externalIds.some(e => e.externalId === recordingId)).toBe(true)
        expect(trackRow.externalIds.some(e => e.externalId === releaseGroupId)).toBe(false)
    })
})
