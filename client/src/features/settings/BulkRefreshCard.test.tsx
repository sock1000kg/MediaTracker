// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClient } from "@tanstack/react-query"
import { renderWithProviders } from "@/test/render"
import { BulkRefreshCard } from "./BulkRefreshCard"
import * as mediaApi from "@/api/media"
import * as jobsApi from "@/api/jobs"
import { JobAlreadyRunningError } from "@/lib/jobs"

vi.mock("@/api/media", async () => {
    const actual = await vi.importActual<typeof import("@/api/media")>("@/api/media")
    return {
        ...actual,
        startBulkRefresh: vi.fn(),
    }
})

vi.mock("@/api/jobs", () => ({
    fetchJob: vi.fn(),
    fetchJobs: vi.fn().mockResolvedValue([]),
}))

describe("BulkRefreshCard", () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(jobsApi.fetchJobs).mockResolvedValue([])
    })

    it("renders scope selector, force checkbox, and submit button", () => {
        renderWithProviders(<BulkRefreshCard />)

        expect(screen.getByText("Refresh from providers")).toBeInTheDocument()
        expect(screen.getByRole("combobox", { name: "Media type scope" })).toBeInTheDocument()
        expect(screen.getByLabelText("Include recently refreshed items")).not.toBeChecked()
        expect(screen.getByRole("button", { name: "Refresh library" })).toBeEnabled()
    })

    it("submits selected options, polls progress, renders summary + errors, and invalidates caches on completion", async () => {
        const user = userEvent.setup()
        const queryClient = new QueryClient({
            defaultOptions: { queries: { retry: false } },
        })
        const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries")

        vi.mocked(mediaApi.startBulkRefresh).mockResolvedValueOnce({ jobId: "refresh-job-1" })
        vi.mocked(jobsApi.fetchJob).mockResolvedValue({
            id: "refresh-job-1",
            name: "media.bulkRefresh",
            status: "completed",
            progress: 100,
            result: {
                total: 10,
                refreshed: 7,
                skipped: 2,
                failed: 1,
                errors: [{ mediaId: "m1", title: "Broken Movie", reason: "Provider 503" }],
                errorsTruncated: 0,
            },
            error: null,
            createdAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
        })

        renderWithProviders(<BulkRefreshCard />, { queryClient })

        await user.click(screen.getByLabelText("Include recently refreshed items"))
        await user.click(screen.getByRole("button", { name: "Refresh library" }))

        await waitFor(() => {
            expect(mediaApi.startBulkRefresh).toHaveBeenCalledWith({ force: true })
        })

        await waitFor(() => {
            expect(screen.getByText("Refresh Summary")).toBeInTheDocument()
            expect(screen.getByText("7")).toBeInTheDocument()
            expect(screen.getByText("2")).toBeInTheDocument()
            expect(screen.getByText("1")).toBeInTheDocument()
            expect(screen.getByText("10")).toBeInTheDocument()
            expect(screen.getByText("Failed items (1)")).toBeInTheDocument()
            expect(screen.getByText("Broken Movie")).toBeInTheDocument()
            expect(screen.getByText("Provider 503")).toBeInTheDocument()
        })

        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["logs"] })
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["medias"] })
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["collections"] })
        expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["tags"] })
    })

    it("attaches to the existing job when startBulkRefresh throws JobAlreadyRunningError (409)", async () => {
        const user = userEvent.setup()

        vi.mocked(mediaApi.startBulkRefresh).mockRejectedValueOnce(
            new JobAlreadyRunningError("A bulk refresh is already running", "existing-job-9")
        )
        vi.mocked(jobsApi.fetchJob).mockResolvedValue({
            id: "existing-job-9",
            name: "media.bulkRefresh",
            status: "active",
            progress: 42,
            result: null,
            error: null,
            createdAt: new Date().toISOString(),
            finishedAt: null,
        })

        renderWithProviders(<BulkRefreshCard />)

        await user.click(screen.getByRole("button", { name: "Refresh library" }))

        await waitFor(() => {
            expect(jobsApi.fetchJob).toHaveBeenCalledWith("existing-job-9")
            expect(screen.getByText("Refreshing… 42%")).toBeInTheDocument()
            expect(screen.getByRole("progressbar", { name: "Refresh progress" })).toHaveAttribute("aria-valuenow", "42")
        })
    })

    it("resumes an active media.bulkRefresh job on mount", async () => {
        vi.mocked(jobsApi.fetchJobs).mockResolvedValueOnce([
            {
                id: "active-job-3",
                name: "media.bulkRefresh",
                status: "active",
                progress: 65,
                result: null,
                error: null,
                createdAt: new Date().toISOString(),
                finishedAt: null,
            },
        ])
        vi.mocked(jobsApi.fetchJob).mockResolvedValue({
            id: "active-job-3",
            name: "media.bulkRefresh",
            status: "active",
            progress: 65,
            result: null,
            error: null,
            createdAt: new Date().toISOString(),
            finishedAt: null,
        })

        renderWithProviders(<BulkRefreshCard />)

        await waitFor(() => {
            expect(jobsApi.fetchJobs).toHaveBeenCalledWith("media.bulkRefresh", 1)
            expect(jobsApi.fetchJob).toHaveBeenCalledWith("active-job-3")
            expect(screen.getByText("Refreshing… 65%")).toBeInTheDocument()
            expect(screen.getByRole("button", { name: "Refreshing…" })).toBeDisabled()
        })
    })
})
