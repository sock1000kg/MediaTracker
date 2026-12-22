import { jest } from "@jest/globals"
import {
    RateLimiter,
    MusicBrainzClient,
    MusicBrainzHttpError,
    musicBrainzClient,
} from "@/services/search/musicBrainzClient.js"
import { musicBrainzSearchService } from "@/services/search/musicBrainzSearchService.js"

describe("MusicBrainzClient unit tests", () => {
    afterEach(() => {
        jest.restoreAllMocks()
        jest.useRealTimers()
    })

    test("RateLimiter spaces calls >= 1 s apart (fake timers)", async () => {
        jest.useFakeTimers()
        const limiter = new RateLimiter(1000)
        const timestamps: number[] = []

        const p1 = limiter.schedule(async () => {
            timestamps.push(Date.now())
            return "one"
        })
        const p2 = limiter.schedule(async () => {
            timestamps.push(Date.now())
            return "two"
        })

        // Give microtasks a turn to schedule
        await Promise.resolve()
        expect(timestamps).toHaveLength(1)

        // Advance 500 ms - second call must not run yet
        jest.advanceTimersByTime(500)
        await Promise.resolve()
        expect(timestamps).toHaveLength(1)

        // Advance remaining 500 ms (total 1000 ms)
        jest.advanceTimersByTime(500)
        await Promise.resolve()
        expect(timestamps).toHaveLength(2)

        const [r1, r2] = await Promise.all([p1, p2])
        expect(r1).toBe("one")
        expect(r2).toBe("two")
        expect(timestamps[1] - timestamps[0]).toBeGreaterThanOrEqual(1000)
    })

    test("getRecording returns null on a 404 response", async () => {
        const client = new MusicBrainzClient()
        jest.spyOn(client, "fetchJson").mockRejectedValue(new MusicBrainzHttpError(404))

        expect(await client.getRecording("rec-missing")).toBeNull()
    })

    test("getRecording returns the parsed recording on a 200", async () => {
        const client = new MusicBrainzClient()
        const fetchSpy = jest.spyOn(client, "fetchJson").mockResolvedValue({
            id: "rec-alison",
            title: "Alison",
            length: 231000,
            "first-release-date": "1993-05-17",
            "artist-credit": [{ name: "Slowdive" }],
            releases: [
                {
                    id: "rel-souvlaki",
                    status: "Official",
                    "release-group": { id: "rg-souvlaki", "primary-type": "Album", "secondary-types": [] },
                },
            ],
        })

        const rec = await client.getRecording("rec-alison")

        expect(rec).toMatchObject({ id: "rec-alison", title: "Alison", length: 231000 })
        expect(rec?.["artist-credit"]).toEqual([{ name: "Slowdive" }])
        expect(rec?.releases?.[0]["release-group"]?.id).toBe("rg-souvlaki")

        const calledUrl = String(fetchSpy.mock.calls[0][0])
        expect(calledUrl).toContain("/recording/rec-alison")
        expect(calledUrl).toContain("inc=artist-credits+releases+release-groups")
    })

    test("getRecording returns null for an empty id and lets other errors throw", async () => {
        const client = new MusicBrainzClient()
        const fetchSpy = jest.spyOn(client, "fetchJson")

        expect(await client.getRecording("  ")).toBeNull()
        expect(fetchSpy).not.toHaveBeenCalled()

        fetchSpy.mockRejectedValue(new MusicBrainzHttpError(503))
        await expect(client.getRecording("rec-down")).rejects.toBeInstanceOf(MusicBrainzHttpError)
    })
})

describe("MusicBrainzClient error propagation", () => {
    afterEach(() => {
        jest.restoreAllMocks()
        jest.useRealTimers()
    })

    it("returns null on 404 for getRelease, searchRelease, and getReleaseByReleaseGroup", async () => {
        jest.spyOn(musicBrainzClient, "fetchJson").mockRejectedValue(new MusicBrainzHttpError(404))

        await expect(musicBrainzClient.getRelease("missing-id")).resolves.toBeNull()
        await expect(musicBrainzClient.searchRelease("Artist", "Missing Album")).resolves.toBeNull()
        await expect(musicBrainzClient.getReleaseByReleaseGroup("missing-rg")).resolves.toBeNull()
    })

    it("rethrows 503 errors from getRelease, searchRelease, and getReleaseByReleaseGroup", async () => {
        const err = new MusicBrainzHttpError(503)
        jest.spyOn(musicBrainzClient, "fetchJson").mockRejectedValue(err)

        await expect(musicBrainzClient.getRelease("rel-id")).rejects.toBe(err)
        await expect(musicBrainzClient.searchRelease("Artist", "Album")).rejects.toBe(err)
        await expect(musicBrainzClient.getReleaseByReleaseGroup("rg-id")).rejects.toBe(err)
    })

    it("rethrows network errors from getRelease, searchRelease, and getReleaseByReleaseGroup", async () => {
        const err = new Error("network down")
        jest.spyOn(musicBrainzClient, "fetchJson").mockRejectedValue(err)

        await expect(musicBrainzClient.getRelease("rel-id")).rejects.toBe(err)
        await expect(musicBrainzClient.searchRelease("Artist", "Album")).rejects.toBe(err)
        await expect(musicBrainzClient.getReleaseByReleaseGroup("rg-id")).rejects.toBe(err)
    })

    it("causes fetchAlbumTracks to throw 503 AppError without calling searchRelease when getReleaseByReleaseGroup throws 503", async () => {
        const rgSpy = jest.spyOn(musicBrainzClient, "getReleaseByReleaseGroup").mockRejectedValue(new MusicBrainzHttpError(503))
        const searchSpy = jest.spyOn(musicBrainzClient, "searchRelease")

        await expect(
            musicBrainzSearchService.fetchAlbumTracks("Artist", "Album", "mbid-1", "rg-1")
        ).rejects.toMatchObject({
            status: 503,
            message: "MusicBrainz is unavailable",
        })
        expect(rgSpy).toHaveBeenCalledTimes(1)
        expect(searchSpy).not.toHaveBeenCalled()
    })
})
