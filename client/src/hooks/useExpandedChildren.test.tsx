// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { renderWithProviders } from "@/test/render"
import { LogRow } from "@/components/logs/LogRow"
import * as searchApi from "@/api/search"
import type { Log } from "@/types/mainTypes"
import type { TvResult, TvSeasonResult } from "@/types/search"

vi.mock("@/api/search")
vi.mock("@/api/logs", () => ({
  fetchLogs: vi.fn().mockResolvedValue([]),
  editLog: vi.fn().mockResolvedValue({}),
}))
vi.mock("@/api/media", () => ({
  getMediaChildren: vi.fn().mockResolvedValue([]),
  createMediaAndLog: vi.fn().mockResolvedValue({}),
}))
vi.mock("@/api/tags", () => ({ fetchTags: vi.fn().mockResolvedValue([]) }))

const SHOW_MEDIA_ID = "show-media-1"
const TMDB_ID = 14693

const makeLog = (over: Omit<Partial<Log>, "media"> & { media: Log["media"] }): Log => ({
  id: "log",
  status: "completed",
  rating: 80,
  notes: "",
  logged_at: "2026-01-01T00:00:00Z",
  entries: [],
  entryCount: 0,
  tags: [],
  ...over,
})

const showLog = (details: Record<string, unknown> = {}): Log => makeLog({
  id: "log-show",
  media: {
    id: SHOW_MEDIA_ID,
    title: "The Show",
    provider: "tmdb",
    providerId: `tv:${TMDB_ID}`,
    subtype: "show",
    details,
    mediaType: { name: "tv" },
  } as unknown as Log["media"],
})

const seasonLog = makeLog({
  id: "log-season-1",
  media: {
    id: "season-media-1",
    title: "The Show: Season 1",
    provider: "tmdb",
    providerId: `tv:${TMDB_ID}:s1`,
    subtype: "season",
    position: 1,
    parentId: SHOW_MEDIA_ID,
    details: { seasonNumber: 1 },
    mediaType: { name: "tv" },
  } as unknown as Log["media"],
})

const season = (n: number): TvSeasonResult => ({
  mediaType: "tv",
  subtype: "season",
  source: "tmdb",
  sourceId: `tv:${TMDB_ID}:s${n}`,
  title: `The Show: Season ${n}`,
  details: { seasonNumber: n, episodeCount: 10 },
})

const showResult: TvResult = {
  mediaType: "tv",
  subtype: "show",
  source: "tmdb",
  sourceId: `tv:${TMDB_ID}`,
  title: "The Show",
}

function renderShow(log: Log) {
  return renderWithProviders(
    <LogRow log={log} onEdit={vi.fn()} onDelete={vi.fn()} childrenLogs={[seasonLog]} />
  )
}

describe("useExpandedChildren TV seasons", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("fetches the season list when the show has no seasonCount and merges logged seasons", async () => {
    vi.mocked(searchApi.getTvSeasons).mockResolvedValue({
      show: showResult,
      seasons: [season(1), season(2)],
    })
    const user = userEvent.setup()
    renderShow(showLog())

    await user.click(screen.getByRole("button", { name: /Show seasons/i }))

    await waitFor(() => expect(screen.getByText("Season 1")).toBeInTheDocument())
    expect(screen.getByText("Season 2")).toBeInTheDocument()
    expect(searchApi.getTvSeasons).toHaveBeenCalledWith(TMDB_ID)
  })

  it("falls back to seasonCount and logged children when fetching the seasons fails", async () => {
    vi.mocked(searchApi.getTvSeasons).mockRejectedValue(new Error("offline"))
    const user = userEvent.setup()
    renderShow(showLog({ seasonCount: 2 }))

    await user.click(screen.getByRole("button", { name: /Show seasons/i }))

    await waitFor(() => expect(screen.getByText("Season 1")).toBeInTheDocument())
    expect(screen.getByText("Season 2")).toBeInTheDocument()
    expect(searchApi.getTvSeasons).toHaveBeenCalledWith(TMDB_ID)
  })
})
