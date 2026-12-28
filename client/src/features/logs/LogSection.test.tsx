// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { QueryClientProvider } from "@tanstack/react-query"
import { MemoryRouter, useLocation } from "react-router-dom"
import { createTestQueryClient, renderWithProviders } from "@/test/render"
import LogsSection from "./LogSection"
import * as logsApi from "@/api/logs"
import type { Log } from "@/types/mainTypes"

vi.mock("@/api/logs", () => ({
  fetchLogs: vi.fn(),
  editLog: vi.fn().mockResolvedValue({}),
  deleteLog: vi.fn().mockResolvedValue({}),
  deleteWarningLog: vi.fn().mockResolvedValue({}),
}))
vi.mock("@/api/letters", () => ({
  fetchLetters: vi.fn().mockResolvedValue([]),
  fetchLetterSummary: vi.fn().mockResolvedValue({ sealed: 0, ready: 0 }),
}))
vi.mock("@/api/mediaType", () => ({ fetchMediaTypes: vi.fn().mockResolvedValue([]) }))
vi.mock("@/api/tags", () => ({ fetchTags: vi.fn().mockResolvedValue([]) }))
vi.mock("@/api/media", () => ({
  fetchMedias: vi.fn().mockResolvedValue([]),
  getMediaChildren: vi.fn().mockResolvedValue([]),
  createMediaAndLog: vi.fn().mockResolvedValue({}),
}))
vi.mock("@/api/user", () => ({
  fetchMe: vi.fn().mockResolvedValue({ preferences: {} }),
  updatePreferences: vi.fn().mockResolvedValue({}),
}))

const ALBUM_MEDIA_ID = "album-media-1"

const makeLog = (over: Omit<Partial<Log>, "media"> & { media: Log["media"] }): Log => ({
  id: "log",
  status: "completed",
  rating: 90,
  notes: "",
  logged_at: "2026-01-01T00:00:00Z",
  entries: [],
  entryCount: 0,
  tags: [],
  collectionIds: [],
  ...over,
})

const parentLog = makeLog({
  id: "log-damn",
  logged_at: "2026-02-01T00:00:00Z",
  media: {
    id: ALBUM_MEDIA_ID,
    title: "DAMN.",
    creator: "Kendrick Lamar",
    year: 2017,
    subtype: "album",
    details: {},
    mediaType: { name: "music" },
  } as unknown as Log["media"],
})

const childLog = makeLog({
  id: "log-fear",
  logged_at: "2026-01-01T00:00:00Z",
  tags: [{ id: "tag-fav", name: "fav" }],
  media: {
    id: "track-media-1",
    title: "FEAR.",
    creator: "Kendrick Lamar",
    year: 2017,
    subtype: "track",
    parentId: ALBUM_MEDIA_ID,
    details: { trackNumber: 6 },
    mediaType: { name: "music" },
  } as unknown as Log["media"],
})

function LocationDisplay() {
  const loc = useLocation()
  return <div data-testid="location-search">{loc.search}</div>
}

describe("LogsSection child logs", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    vi.mocked(logsApi.fetchLogs).mockResolvedValue([parentLog, childLog])
  })

  it("nests a matching child under its parent, but shows it as a top-level row when only it matches the tag filter", async () => {
    const user = userEvent.setup()
    renderWithProviders(<LogsSection />)

    await screen.findByText("DAMN.")
    expect(screen.queryByText("FEAR.")).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Filter" }))
    await user.click(await screen.findByRole("menuitem", { name: /Tag/ }))
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /fav/i }))

    await waitFor(() => expect(screen.getByText("FEAR.")).toBeInTheDocument())
    expect(screen.queryByText("DAMN.")).not.toBeInTheDocument()
    expect(screen.queryByText("No logs match your filters.")).not.toBeInTheDocument()
  })

  it("shows an error alert instead of the empty state when fetching logs fails, and retries on click", async () => {
    vi.mocked(logsApi.fetchLogs)
      .mockRejectedValueOnce(new Error("Server error"))
      .mockResolvedValueOnce([parentLog])
    const user = userEvent.setup()
    renderWithProviders(<LogsSection />)

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("Server error")
    expect(screen.queryByText("Search for a media and create one!")).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Retry" }))
    await screen.findByText("DAMN.")
    expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2)
  })
})

describe("LogsSection URL-synced filters", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    vi.mocked(logsApi.fetchLogs).mockResolvedValue([parentLog, childLog])
  })

  it("initializes tag filter from ?tag=fav in URL", async () => {
    const queryClient = createTestQueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/logs?tag=fav"]}>
          <LogsSection />
          <LocationDisplay />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => expect(screen.getByText("FEAR.")).toBeInTheDocument())
    expect(screen.queryByText("DAMN.")).not.toBeInTheDocument()
    expect(screen.getByTestId("location-search")).toHaveTextContent("?tag=fav")
  })

  it("updates URL search params when toggling a filter", async () => {
    const user = userEvent.setup()
    const queryClient = createTestQueryClient()
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={["/logs"]}>
          <LogsSection />
          <LocationDisplay />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await screen.findByText("DAMN.")
    expect(screen.getByTestId("location-search")).toHaveTextContent("")

    await user.click(screen.getByRole("button", { name: "Filter" }))
    await user.click(await screen.findByRole("menuitem", { name: /Tag/ }))
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /fav/i }))

    await waitFor(() => expect(screen.getByTestId("location-search")).toHaveTextContent("?tag=fav"))

    // Toggle off removes the param cleanly
    await user.click(await screen.findByRole("menuitemcheckbox", { name: /fav/i }))
    await waitFor(() => expect(screen.getByTestId("location-search")).toHaveTextContent(""))
  })
})
