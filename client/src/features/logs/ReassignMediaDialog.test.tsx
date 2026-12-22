// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { renderWithProviders } from "@/test/render"
import { ReassignMediaDialog } from "./ReassignMediaDialog"
import * as searchApi from "@/api/search"
import * as logsApi from "@/api/logs"
import type { Log } from "@/types/mainTypes"
import type { MovieResult } from "@/types/search"

vi.mock("@/api/search")
vi.mock("@/api/logs")

const makeLog = (): Log => ({
  id: "log-1",
  status: "completed",
  rating: 80,
  notes: "",
  logged_at: "2026-01-01T00:00:00Z",
  entries: [],
  entryCount: 0,
  tags: [],
  collectionIds: [],
  media: {
    id: "media-1",
    userId: "user-1",
    title: "Heat",
    year: 1995,
    description: null,
    created_at: "2026-01-01T00:00:00Z",
    mediaType: { name: "movie" },
    provider: "tmdb",
    providerId: "movie-current",
  } as Log["media"],
})

const makeMovie = (over: Partial<MovieResult> = {}): MovieResult => ({
  source: "tmdb",
  mediaType: "movie",
  sourceId: "movie-current",
  title: "Heat",
  year: "1995",
  originalTitle: null,
  description: null,
  imageUrl: null,
  ...over,
})

function renderDialog(onOpenChange = vi.fn(), onReassigned = vi.fn()) {
  const utils = renderWithProviders(
    <ReassignMediaDialog log={makeLog()} open onOpenChange={onOpenChange} onReassigned={onReassigned} />
  )
  return { ...utils, onOpenChange, onReassigned }
}

describe("ReassignMediaDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(searchApi.searchMovies).mockResolvedValue({
      results: [
        makeMovie(),
        makeMovie({ sourceId: "movie-other", year: "1986", description: "The TV movie" }),
      ],
      nextStartIndex: null,
    })
    vi.mocked(logsApi.reassignLogMedia).mockResolvedValue(makeLog())
  })

  it("searches by the logged title, marks the current match, and reassigns on Select", async () => {
    const user = userEvent.setup()
    const { onOpenChange, onReassigned } = renderDialog()

    const title = screen.getByLabelText("Movie title") as HTMLInputElement
    expect(title.value).toBe("Heat")

    expect(await screen.findByText(/1986/)).toBeInTheDocument()
    expect(searchApi.searchMovies).toHaveBeenCalledWith("Heat", 1, {})

    expect(screen.getByRole("button", { name: "Current" })).toBeDisabled()

    await user.click(screen.getByRole("button", { name: "Select" }))

    await waitFor(() =>
      expect(logsApi.reassignLogMedia).toHaveBeenCalledWith(
        "log-1",
        expect.objectContaining({ sourceId: "movie-other" })
      )
    )
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(onReassigned).toHaveBeenCalled()
  })

  it("shows the server error and stays open when the reassignment fails", async () => {
    const user = userEvent.setup()
    vi.mocked(logsApi.reassignLogMedia).mockRejectedValue(new Error("Nope"))
    const { onOpenChange } = renderDialog()

    await screen.findByText(/1986/)
    await user.click(screen.getByRole("button", { name: "Select" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("Nope")
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it("searches again with an edited title and year", async () => {
    const user = userEvent.setup()
    renderDialog()

    await screen.findByText(/1986/)

    const title = screen.getByLabelText("Movie title")
    await user.clear(title)
    await user.type(title, "Heat Wave")
    await user.type(screen.getByLabelText("Year"), "1995")
    await user.click(screen.getByRole("button", { name: "Search" }))

    await waitFor(() =>
      expect(searchApi.searchMovies).toHaveBeenLastCalledWith("Heat Wave", 1, { year: 1995 })
    )
  })
})
