import { jest } from "@jest/globals"

const syncOpenLibraryBooks = jest.fn<() => Promise<{ processed: number; updated: number }>>()

jest.unstable_mockModule("@/services/openLibrarySyncService.js", () => ({ syncOpenLibraryBooks }))

const { runBackfill, parseBackfillTarget } = await import("@/scripts/backfillRunner.js")

describe("backfill script runner", () => {
    beforeEach(() => {
        jest.clearAllMocks()
        syncOpenLibraryBooks.mockResolvedValue({ processed: 5, updated: 4 })
    })

    test("all runs the Open Library sync", async () => {
        const lines: string[] = []
        const res = await runBackfill("all", l => lines.push(l))
        expect(syncOpenLibraryBooks).toHaveBeenCalledTimes(1)
        expect(res).toEqual({ openlibrary: { processed: 5, updated: 4 } })
        expect(lines).toHaveLength(1)
    })

    test("openlibrary runs only the Open Library sync", async () => {
        await runBackfill("openlibrary", () => {})
        expect(syncOpenLibraryBooks).toHaveBeenCalledTimes(1)
    })

    test("a failing service rejects (the script exits non-zero)", async () => {
        syncOpenLibraryBooks.mockRejectedValue(new Error("db down"))
        await expect(runBackfill("openlibrary", () => {})).rejects.toThrow("db down")
    })

    test("the target defaults to all and rejects unknown names, including music", () => {
        expect(parseBackfillTarget(undefined)).toBe("all")
        expect(parseBackfillTarget("openlibrary")).toBe("openlibrary")
        expect(() => parseBackfillTarget("music")).toThrow(/Unknown backfill target/)
        expect(() => parseBackfillTarget("movies")).toThrow(/Unknown backfill target/)
    })
})
