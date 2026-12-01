import { jest } from "@jest/globals"
import {
    RateLimiter,
    MusicBrainzClient,
    MusicBrainzHttpError,
} from "@/services/search/musicBrainzClient.js"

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
