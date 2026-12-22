import request from "supertest"
import { jest } from "@jest/globals"
import app from "@/app.js"
import { prisma } from "@/tests/jest.setup.js"
import { getQueue } from "@/queue/index.js"
import { completeChildrenForParent, enqueueChildCompletionIfEligible } from "@/services/childCompletionService.js"
import { tmdbSearchService } from "@/services/search/tmdbSearchService.js"
import { musicBrainzSearchService } from "@/services/search/musicBrainzSearchService.js"
import { toDayPrecision } from "@/utilities.js"
import type { SearchResult } from "@/schemas/search/searchSchemas.js"

describe("Auto-complete child logs when parent show/album is completed", () => {
    const username = "ChildCompletionUser"
    let userId: string
    let systemUserId: string
    let tvTypeId: string
    let musicTypeId: string

    const createdMediaIds: string[] = []

    const dayIso = (d: Date | null | undefined) => d?.toISOString().slice(0, 10) ?? null

    beforeAll(async () => {
        await prisma.user.deleteMany({ where: { username } })
        await request(app).post("/auth/register").send({
            username,
            password: "StrongPass1!",
            displayName: username,
            registerKey: process.env.REGISTER_KEY,
        })
        const user = await prisma.user.findUniqueOrThrow({ where: { username } })
        userId = user.id

        const sys = await prisma.user.findUniqueOrThrow({ where: { username: "system" } })
        systemUserId = sys.id

        const tvType = await prisma.mediaType.findFirstOrThrow({ where: { name: "tv", userId: systemUserId } })
        const musicType = await prisma.mediaType.findFirstOrThrow({ where: { name: "music", userId: systemUserId } })
        tvTypeId = tvType.id
        musicTypeId = musicType.id
    })

    afterEach(() => {
        jest.restoreAllMocks()
    })

    afterAll(async () => {
        await prisma.userLogs.deleteMany({ where: { userId } })
        await prisma.media.deleteMany({
            where: {
                OR: [
                    { id: { in: createdMediaIds } },
                    { providerId: { startsWith: "tv:999001" } },
                    { providerId: { startsWith: "tv:999002" } },
                    { providerId: { startsWith: "cc-rg-" } },
                    { providerId: { startsWith: "cc-track-" } },
                ],
            },
        })
        await prisma.user.deleteMany({ where: { username } })
    })

    it("completes unlogged seasons with today/today, closes open in-progress season, and leaves completed/dropped untouched", async () => {
        const now = new Date("2026-06-15T12:00:00.000Z")
        const today = toDayPrecision(now)!
        const earlierStart = new Date("2026-05-01T12:00:00.000Z")
        const oldStart = new Date("2025-01-10T12:00:00.000Z")
        const oldEnd = new Date("2025-02-10T12:00:00.000Z")

        const show = await prisma.media.create({
            data: {
                title: "CC Test Show",
                mediaTypeId: tvTypeId,
                userId: systemUserId,
                provider: "tmdb",
                providerId: "tv:999001",
                subtype: "show",
                externalIds: { create: [{ provider: "tmdb", externalId: "999001" }] },
            },
        })
        createdMediaIds.push(show.id)

        // Pre-existing seasons:
        // S1: already completed (rating 95, old dates) — must stay untouched
        // S2: in progress with open entry — must become completed and close entry
        // S3: dropped (rating 20) — must stay dropped and untouched
        // S4: returned by TMDB only (unlogged) — must be created and completed with today/today
        const s1 = await prisma.media.create({
            data: {
                title: "CC Test Show: Season 1",
                mediaTypeId: tvTypeId,
                userId: systemUserId,
                provider: "tmdb",
                providerId: "tv:999001:s1",
                subtype: "season",
                parentId: show.id,
                externalIds: { create: [{ provider: "tmdb", externalId: "tv:999001:s1" }] },
            },
        })
        const s2 = await prisma.media.create({
            data: {
                title: "CC Test Show: Season 2",
                mediaTypeId: tvTypeId,
                userId: systemUserId,
                provider: "tmdb",
                providerId: "tv:999001:s2",
                subtype: "season",
                parentId: show.id,
                externalIds: { create: [{ provider: "tmdb", externalId: "tv:999001:s2" }] },
            },
        })
        const s3 = await prisma.media.create({
            data: {
                title: "CC Test Show: Season 3",
                mediaTypeId: tvTypeId,
                userId: systemUserId,
                provider: "tmdb",
                providerId: "tv:999001:s3",
                subtype: "season",
                parentId: show.id,
                externalIds: { create: [{ provider: "tmdb", externalId: "tv:999001:s3" }] },
            },
        })
        createdMediaIds.push(s1.id, s2.id, s3.id)

        const s1Log = await prisma.userLogs.create({
            data: {
                userId,
                mediaId: s1.id,
                status: "completed",
                rating: 95,
                entries: { create: [{ startedAt: oldStart, finishedAt: oldEnd }] },
            },
        })
        const s2Log = await prisma.userLogs.create({
            data: {
                userId,
                mediaId: s2.id,
                status: "in_progress",
                rating: 80,
                entries: { create: [{ startedAt: earlierStart, finishedAt: null }] },
            },
        })
        const s3Log = await prisma.userLogs.create({
            data: {
                userId,
                mediaId: s3.id,
                status: "dropped",
                rating: 20,
            },
        })

        const mockedSeasons: SearchResult[] = [1, 2, 3, 4].map((n) => ({
            mediaType: "tv",
            subtype: "season",
            title: `CC Test Show: Season ${n}`,
            creator: "Creator",
            year: "2026",
            description: "",
            source: "tmdb",
            sourceId: `tv:999001:s${n}`,
            imageUrl: null,
            details: { episodeCount: 10 },
            externalIds: [{ provider: "tmdb", id: `tv:999001:s${n}` }],
        }))

        jest.spyOn(tmdbSearchService, "fetchTvSeasons").mockResolvedValue({
            show: {
                mediaType: "tv",
                subtype: "show",
                title: "CC Test Show",
                creator: "Creator",
                year: "2026",
                description: "",
                source: "tmdb",
                sourceId: "tv:999001",
                imageUrl: null,
                details: { seasonCount: 4 },
                externalIds: [{ provider: "tmdb", id: "999001" }],
            },
            seasons: mockedSeasons,
        })

        const res = await completeChildrenForParent(userId, show.id, { now })
        expect(res).toEqual({ created: 1, updated: 1, skipped: 2 })

        // S1 untouched
        const s1After = await prisma.userLogs.findUniqueOrThrow({ where: { id: s1Log.id }, include: { entries: true } })
        expect(s1After.status).toBe("completed")
        expect(s1After.rating).toBe(95)
        expect(s1After.entries).toHaveLength(1)
        expect(dayIso(s1After.entries[0].startedAt)).toBe(dayIso(oldStart))
        expect(dayIso(s1After.entries[0].finishedAt)).toBe(dayIso(oldEnd))

        // S2 completed & open entry closed
        const s2After = await prisma.userLogs.findUniqueOrThrow({ where: { id: s2Log.id }, include: { entries: true } })
        expect(s2After.status).toBe("completed")
        expect(s2After.rating).toBe(80)
        expect(s2After.entries).toHaveLength(1)
        expect(dayIso(s2After.entries[0].startedAt)).toBe(dayIso(earlierStart))
        expect(dayIso(s2After.entries[0].finishedAt)).toBe(dayIso(today))

        // S3 dropped & untouched
        const s3After = await prisma.userLogs.findUniqueOrThrow({ where: { id: s3Log.id }, include: { entries: true } })
        expect(s3After.status).toBe("dropped")
        expect(s3After.rating).toBe(20)
        expect(s3After.entries).toHaveLength(0)

        // S4 created & completed with today/today
        const s4 = await prisma.media.findFirstOrThrow({ where: { provider: "tmdb", providerId: "tv:999001:s4" } })
        createdMediaIds.push(s4.id)
        expect(s4.parentId).toBe(show.id)
        const s4Log = await prisma.userLogs.findUniqueOrThrow({
            where: { userId_mediaId: { userId, mediaId: s4.id } },
            include: { entries: true },
        })
        expect(s4Log.status).toBe("completed")
        expect(s4Log.entries).toHaveLength(1)
        expect(dayIso(s4Log.entries[0].startedAt)).toBe(dayIso(today))
        expect(dayIso(s4Log.entries[0].finishedAt)).toBe(dayIso(today))
    })

    it("completes album tracks and inherits parent entry startedAt/finishedAt", async () => {
        const start = new Date("2026-04-01T12:00:00.000Z")
        const end = new Date("2026-04-03T12:00:00.000Z")

        const album = await prisma.media.create({
            data: {
                title: "CC Test Album",
                creator: "CC Artist",
                mediaTypeId: musicTypeId,
                userId: systemUserId,
                provider: "musicbrainz",
                providerId: "cc-rg-album-1",
                subtype: "album",
                externalIds: { create: [{ provider: "musicbrainz", externalId: "cc-rg-album-1" }] },
            },
        })
        createdMediaIds.push(album.id)

        const mockedTracks: SearchResult[] = [1, 2].map((n) => ({
            mediaType: "music",
            subtype: "track",
            title: `CC Track ${n}`,
            creator: "CC Artist",
            year: "2026",
            description: null,
            source: "musicbrainz",
            sourceId: `cc-track-${n}`,
            imageUrl: null,
            details: { durationSec: 200 },
            externalIds: [{ provider: "musicbrainz", id: `cc-track-${n}` }],
        }))

        jest.spyOn(musicBrainzSearchService, "fetchAlbumTracks").mockResolvedValue({
            album: {
                mediaType: "music",
                subtype: "album",
                title: "CC Test Album",
                creator: "CC Artist",
                year: "2026",
                description: null,
                source: "musicbrainz",
                sourceId: "cc-rg-album-1",
                imageUrl: null,
                details: {},
                externalIds: [{ provider: "musicbrainz", id: "cc-rg-album-1" }],
            },
            tracks: mockedTracks,
            provider: "musicbrainz",
        })

        const res = await completeChildrenForParent(userId, album.id, { startedAt: start, finishedAt: end })
        expect(res).toEqual({ created: 2, updated: 0, skipped: 0 })

        for (const n of [1, 2]) {
            const track = await prisma.media.findFirstOrThrow({
                where: { provider: "musicbrainz", providerId: `cc-track-${n}` },
            })
            createdMediaIds.push(track.id)
            expect(track.parentId).toBe(album.id)

            const log = await prisma.userLogs.findUniqueOrThrow({
                where: { userId_mediaId: { userId, mediaId: track.id } },
                include: { entries: true },
            })
            expect(log.status).toBe("completed")
            expect(log.entries).toHaveLength(1)
            expect(dayIso(log.entries[0].startedAt)).toBe(dayIso(start))
            expect(dayIso(log.entries[0].finishedAt)).toBe(dayIso(end))
        }
    })

    it("is idempotent when re-run on the same parent", async () => {
        const album = await prisma.media.findFirstOrThrow({
            where: { provider: "musicbrainz", providerId: "cc-rg-album-1" },
        })
        jest.spyOn(musicBrainzSearchService, "fetchAlbumTracks").mockResolvedValue({
            album: {
                mediaType: "music",
                subtype: "album",
                title: "CC Test Album",
                creator: "CC Artist",
                year: "2026",
                description: null,
                source: "musicbrainz",
                sourceId: "cc-rg-album-1",
                imageUrl: null,
                details: {},
            },
            tracks: [1, 2].map((n) => ({
                mediaType: "music",
                subtype: "track",
                title: `CC Track ${n}`,
                creator: "CC Artist",
                year: "2026",
                description: null,
                source: "musicbrainz",
                sourceId: `cc-track-${n}`,
                imageUrl: null,
                details: { durationSec: 200 },
                externalIds: [{ provider: "musicbrainz", id: `cc-track-${n}` }],
            })),
            provider: "musicbrainz",
        })

        const res = await completeChildrenForParent(userId, album.id)
        expect(res).toEqual({ created: 0, updated: 0, skipped: 2 })
    })

    it("completes pre-existing DB children when TMDB lookup fails or API key is missing", async () => {
        const show = await prisma.media.create({
            data: {
                title: "CC Offline Show",
                mediaTypeId: tvTypeId,
                userId: systemUserId,
                provider: "tmdb",
                providerId: "tv:999002",
                subtype: "show",
                externalIds: { create: [{ provider: "tmdb", externalId: "999002" }] },
            },
        })
        const season = await prisma.media.create({
            data: {
                title: "CC Offline Show: Season 1",
                mediaTypeId: tvTypeId,
                userId: systemUserId,
                provider: "tmdb",
                providerId: "tv:999002:s1",
                subtype: "season",
                parentId: show.id,
            },
        })
        createdMediaIds.push(show.id, season.id)

        jest.spyOn(tmdbSearchService, "fetchTvSeasons").mockRejectedValue(new Error("Missing Movie API Key"))

        const res = await completeChildrenForParent(userId, show.id)
        expect(res).toEqual({ created: 1, updated: 0, skipped: 0 })

        const seasonLog = await prisma.userLogs.findUniqueOrThrow({
            where: { userId_mediaId: { userId, mediaId: season.id } },
        })
        expect(seasonLog.status).toBe("completed")
    })

    it("enqueueChildCompletionIfEligible skips non-parent items and non-completed statuses", async () => {
        const enqueueSpy = jest.spyOn(getQueue(), "enqueue")

        // Non-parent subtypes
        expect(await enqueueChildCompletionIfEligible(userId, { id: "m1", subtype: null }, "completed")).toBeNull()
        expect(await enqueueChildCompletionIfEligible(userId, { id: "m2", subtype: "season" }, "completed")).toBeNull()
        expect(await enqueueChildCompletionIfEligible(userId, { id: "m3", subtype: "track" }, "completed")).toBeNull()

        // Non-completed statuses
        expect(await enqueueChildCompletionIfEligible(userId, { id: "s1", subtype: "show" }, "in progress")).toBeNull()
        expect(await enqueueChildCompletionIfEligible(userId, { id: "s2", subtype: "show" }, "wishlist")).toBeNull()
        expect(await enqueueChildCompletionIfEligible(userId, { id: "a1", subtype: "album" }, "dropped")).toBeNull()
        expect(await enqueueChildCompletionIfEligible(userId, { id: "a2", subtype: "album" }, null)).toBeNull()

        expect(enqueueSpy).not.toHaveBeenCalled()
    })
})
