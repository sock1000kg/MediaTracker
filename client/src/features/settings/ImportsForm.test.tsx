// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient } from "@tanstack/react-query"
import { renderWithProviders } from "@/test/render"
import { ImportsForm } from "./ImportsForm"
import * as importsApi from "@/api/imports"
import * as jobsApi from "@/api/jobs"
import * as apiKeyApi from "@/api/apiKey"

vi.mock("@/api/imports", () => ({
    startGoodreadsImport: vi.fn(),
    startMalImport: vi.fn(),
    startAniListImport: vi.fn(),
    startSteamImport: vi.fn(),
    startLetterboxdImport: vi.fn(),
    ImportAlreadyRunningError: class extends Error {
        jobId: string
        constructor(message: string, jobId: string) {
            super(message)
            this.name = "ImportAlreadyRunningError"
            this.jobId = jobId
        }
    },
}))

vi.mock("@/api/jobs", () => ({
    fetchJob: vi.fn(),
    fetchJobs: vi.fn().mockResolvedValue([]),
}))

vi.mock("@/api/logs", () => ({
    fetchLogs: vi.fn().mockResolvedValue([]),
}))

vi.mock("@/api/apiKey", () => ({
    getApiKeys: vi.fn().mockResolvedValue([]),
}))

describe("ImportsForm component", () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it("renders Goodreads, MyAnimeList, and Letterboxd rows with labelled file inputs and accept attributes", async () => {
        renderWithProviders(<ImportsForm />)

        expect(screen.getByText("Goodreads")).toBeInTheDocument()
        expect(screen.getByText("MyAnimeList")).toBeInTheDocument()
        expect(screen.getByText("Letterboxd")).toBeInTheDocument()
        expect(screen.getByLabelText("Goodreads export file")).toBeInTheDocument()
        expect(screen.getByLabelText("MyAnimeList export file")).toBeInTheDocument()
        expect(screen.getByLabelText("Letterboxd export file")).toBeInTheDocument()

        const fileInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'))
        expect(fileInputs).toHaveLength(3)

        const malInput = document.querySelector('input[accept*=".xml"]')
        expect(malInput).not.toBeNull()
        expect(malInput?.getAttribute("accept")).toBe(".xml,.gz,application/xml,application/gzip")

        const boxdInput = document.querySelector('input[accept*=".zip"]')
        expect(boxdInput).not.toBeNull()
        expect(boxdInput?.getAttribute("accept")).toBe(".zip,application/zip")
    })

    it("shows a hint linking to Settings → API Keys when the user has no TMDB key", async () => {
        vi.mocked(apiKeyApi.getApiKeys).mockResolvedValueOnce([
            { service: "rawg", key: "xxx" },
        ])

        renderWithProviders(<ImportsForm />)

        await waitFor(() => {
            const tmdbHint = screen.getByText(/No TMDB key found/i)
            expect(within(tmdbHint).getByText("Settings → API Keys")).toBeInTheDocument()
        })
    })

    it("uploads MAL file through mocked API and shows progress and results including note", async () => {
        const user = userEvent.setup()

        const mockJobResult = {
            id: "mal-job-1",
            name: "import.mal" as const,
            status: "completed" as const,
            progress: 100,
            result: {
                imported: 15,
                updated: 3,
                skipped: 2,
                failures: [],
                notes: ["1 entries had no AniList match and were imported without covers."],
            },
            error: null,
            userId: 1,
            createdAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
        }

        vi.mocked(importsApi.startMalImport).mockResolvedValueOnce({ jobId: "mal-job-1" })
        vi.mocked(jobsApi.fetchJob).mockResolvedValue(mockJobResult)

        renderWithProviders(<ImportsForm />)

        const malInput = document.querySelectorAll('input[type="file"]')[1] as HTMLInputElement
        expect(malInput).toBeDefined()

        const testFile = new File(["<myanimelist></myanimelist>"], "mal-export.xml", { type: "application/xml" })
        await user.upload(malInput, testFile)

        const uploadButtons = screen.getAllByRole("button", { name: /upload/i })
        // Second upload button is for MAL
        await user.click(uploadButtons[1])

        await waitFor(() => {
            expect(importsApi.startMalImport).toHaveBeenCalledWith(testFile)
        })

        await waitFor(() => {
            expect(screen.getByText("15")).toBeInTheDocument()
            expect(screen.getByText("Imported")).toBeInTheDocument()
            expect(screen.getByText("3")).toBeInTheDocument()
            expect(screen.getByText("Updated")).toBeInTheDocument()
            expect(screen.getByText("1 entries had no AniList match and were imported without covers.")).toBeInTheDocument()
        })
    })

    it("uploads Letterboxd ZIP file through mocked API and shows results including unmatched note", async () => {
        const user = userEvent.setup()

        const mockJobResult = {
            id: "boxd-job-1",
            name: "import.letterboxd" as const,
            status: "completed" as const,
            progress: 100,
            result: {
                imported: 12,
                updated: 0,
                skipped: 1,
                unmatched: 2,
                failures: [],
                notes: ["2 films couldn't be matched to TMDB and were added by title."],
            },
            error: null,
            userId: 1,
            createdAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
        }

        vi.mocked(importsApi.startLetterboxdImport).mockResolvedValueOnce({ jobId: "boxd-job-1" })
        vi.mocked(jobsApi.fetchJob).mockResolvedValue(mockJobResult)

        renderWithProviders(<ImportsForm />)

        const boxdInput = document.querySelectorAll('input[type="file"]')[2] as HTMLInputElement
        expect(boxdInput).toBeDefined()

        const testFile = new File(["fake zip content"], "letterboxd-export.zip", { type: "application/zip" })
        await user.upload(boxdInput, testFile)

        const uploadButtons = screen.getAllByRole("button", { name: /upload/i })
        // Third upload button is for Letterboxd
        await user.click(uploadButtons[2])

        await waitFor(() => {
            expect(importsApi.startLetterboxdImport).toHaveBeenCalledWith(testFile)
        })

        await waitFor(() => {
            expect(screen.getByText("12")).toBeInTheDocument()
            expect(screen.getByText("Imported")).toBeInTheDocument()
            expect(screen.getByText("1")).toBeInTheDocument()
            expect(screen.getByText("Skipped")).toBeInTheDocument()
            expect(screen.getByText("2 films couldn't be matched to TMDB and were added by title.")).toBeInTheDocument()
        })
    })

    it("mentions lists on the Letterboxd card and displays list import notes on completion", async () => {
        const user = userEvent.setup()

        const mockJobResult = {
            id: "boxd-job-2",
            name: "import.letterboxd" as const,
            status: "completed" as const,
            progress: 100,
            result: {
                imported: 3,
                updated: 0,
                skipped: 0,
                failures: [],
                lists: 2,
                notes: ["Imported 2 Letterboxd lists into collections (2 films added as Wishlist)."],
            },
            error: null,
            userId: 1,
            createdAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
        }

        vi.mocked(importsApi.startLetterboxdImport).mockResolvedValueOnce({ jobId: "boxd-job-2" })
        vi.mocked(jobsApi.fetchJob).mockResolvedValue(mockJobResult)

        renderWithProviders(<ImportsForm />)

        // Verify Letterboxd card description mentions lists
        expect(screen.getByText(/ratings, diary, watchlist, likes and your lists/)).toBeInTheDocument()

        const boxdInput = document.querySelectorAll('input[type="file"]')[2] as HTMLInputElement
        const testFile = new File(["fake zip content"], "letterboxd-export.zip", { type: "application/zip" })
        await user.upload(boxdInput, testFile)

        const uploadButtons = screen.getAllByRole("button", { name: /upload/i })
        await user.click(uploadButtons[2])

        await waitFor(() => {
            expect(importsApi.startLetterboxdImport).toHaveBeenCalledWith(testFile)
        })

        await waitFor(() => {
            expect(screen.getByText("Imported 2 Letterboxd lists into collections (2 films added as Wishlist).")).toBeInTheDocument()
        })
    })

    it("submits an AniList username, polls import.anilist, and renders the completed summary", async () => {
        const user = userEvent.setup()

        const mockJobResult = {
            id: "anilist-job-1",
            name: "import.anilist" as const,
            status: "completed" as const,
            progress: 100,
            result: {
                imported: 9,
                updated: 0,
                skipped: 4,
                failures: [],
            },
            error: null,
            userId: 1,
            createdAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
        }

        vi.mocked(importsApi.startAniListImport).mockResolvedValueOnce({ jobId: "anilist-job-1" })
        vi.mocked(jobsApi.fetchJob).mockResolvedValue(mockJobResult)

        renderWithProviders(<ImportsForm />)

        expect(screen.getByText("AniList")).toBeInTheDocument()
        expect(screen.getByText("Public AniList username (anime & manga)")).toBeInTheDocument()

        const usernameInput = screen.getByLabelText("AniList username")
        const anilistForm = usernameInput.closest("form")!
        const importButton = within(anilistForm).getByRole("button", { name: /^Import$/i })
        expect(importButton).toBeDisabled()

        await user.type(usernameInput, "myuser")
        expect(importButton).toBeEnabled()
        await user.click(importButton)

        await waitFor(() => {
            expect(importsApi.startAniListImport).toHaveBeenCalledWith("myuser")
        })

        await waitFor(() => {
            expect(jobsApi.fetchJobs).toHaveBeenCalledWith("import.anilist", 1)
            expect(jobsApi.fetchJob).toHaveBeenCalledWith("anilist-job-1")
            expect(screen.getByText("9")).toBeInTheDocument()
            expect(screen.getByText("Imported")).toBeInTheDocument()
            expect(screen.getByText("4")).toBeInTheDocument()
            expect(screen.getByText("Skipped")).toBeInTheDocument()
        })
    })

    it("submits Steam ID with includeUnplayed toggle, polls import.steam, and renders summary", async () => {
        const user = userEvent.setup()

        vi.mocked(apiKeyApi.getApiKeys).mockResolvedValueOnce([
            { service: "steam", key: "steam-key" },
        ])

        const mockJobResult = {
            id: "steam-job-1",
            name: "import.steam" as const,
            status: "completed" as const,
            progress: 100,
            result: {
                imported: 11,
                updated: 0,
                skipped: 3,
                failures: [],
            },
            error: null,
            userId: 1,
            createdAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
        }

        vi.mocked(importsApi.startSteamImport).mockResolvedValueOnce({ jobId: "steam-job-1" })
        vi.mocked(jobsApi.fetchJob).mockResolvedValue(mockJobResult)

        renderWithProviders(<ImportsForm />)

        expect(screen.getByText("Steam")).toBeInTheDocument()
        expect(screen.getByText("Public SteamID64, profile URL, or vanity name")).toBeInTheDocument()

        const steamInput = screen.getByLabelText("Steam ID or profile name")
        const steamForm = steamInput.closest("form")!
        const importButton = within(steamForm).getByRole("button", { name: /^Import$/i })
        const wishlistCheckbox = screen.getByLabelText("Include unplayed games as Wishlist")

        expect(wishlistCheckbox).not.toBeChecked()
        expect(importButton).toBeDisabled()

        await user.type(steamInput, "76561198000000001")
        await user.click(wishlistCheckbox)
        expect(wishlistCheckbox).toBeChecked()

        await waitFor(() => {
            expect(importButton).toBeEnabled()
        })
        await user.click(importButton)

        await waitFor(() => {
            expect(importsApi.startSteamImport).toHaveBeenCalledWith("76561198000000001", true)
        })

        await waitFor(() => {
            expect(jobsApi.fetchJobs).toHaveBeenCalledWith("import.steam", 1)
            expect(jobsApi.fetchJob).toHaveBeenCalledWith("steam-job-1")
            expect(screen.getByText("11")).toBeInTheDocument()
            expect(screen.getByText("Imported")).toBeInTheDocument()
            expect(screen.getByText("3")).toBeInTheDocument()
            expect(screen.getByText("Skipped")).toBeInTheDocument()
        })
    })

    it("invalidates logs, medias, collections, and tags queries when an import completes", async () => {
        const user = userEvent.setup()
        const queryClient = new QueryClient({
            defaultOptions: { queries: { retry: false } },
        })
        const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries")

        const mockJobResult = {
            id: "anilist-job-invalidate",
            name: "import.anilist" as const,
            status: "completed" as const,
            progress: 100,
            result: {
                imported: 2,
                updated: 0,
                skipped: 0,
                failures: [],
            },
            error: null,
            userId: 1,
            createdAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
        }

        vi.mocked(importsApi.startAniListImport).mockResolvedValueOnce({ jobId: "anilist-job-invalidate" })
        vi.mocked(jobsApi.fetchJob).mockResolvedValue(mockJobResult)

        renderWithProviders(<ImportsForm />, { queryClient })

        const usernameInput = screen.getByLabelText("AniList username")
        const anilistForm = usernameInput.closest("form")!
        const importButton = within(anilistForm).getByRole("button", { name: /^Import$/i })

        await user.type(usernameInput, "cacheuser")
        await user.click(importButton)

        await waitFor(() => {
            expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["logs"] })
            expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["medias"] })
            expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["collections"] })
            expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["tags"] })
        })
    })
})
