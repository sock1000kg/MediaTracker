// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen, within } from "@testing-library/react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { MemoryRouter } from "react-router-dom"
import type { ActivityFeedResponse } from "@/api/activity"
import type { Log } from "@/types/mainTypes"
import HomeSection from "./HomeSection"

const fetchRecentActivityMock = vi.fn<() => Promise<ActivityFeedResponse>>()
const fetchLogsMock = vi.fn<() => Promise<Log[]>>()

vi.mock("@/api/activity", () => ({
  fetchRecentActivity: () => fetchRecentActivityMock(),
}))

vi.mock("@/api/logs", () => ({
  fetchLogs: () => fetchLogsMock(),
}))

vi.mock("@/api/media", () => ({
  createMediaWithLog: vi.fn(),
  updateLog: vi.fn(),
}))

vi.mock("@/api/tags", () => ({
  fetchTags: vi.fn().mockResolvedValue([]),
}))

vi.mock("@/api/collections", () => ({
  fetchCollections: vi.fn().mockResolvedValue([]),
}))

vi.mock("@/features/logs/LogJournalDialog", () => ({
  LogJournalDialog: ({
    open,
    media,
    log,
  }: {
    open: boolean
    media: { title: string }
    log?: Log | null
  }) =>
    open ? (
      <div role="dialog" aria-label="Log journal dialog">
        <span data-testid="dialog-media-title">{media.title}</span>
        {log && <span data-testid="dialog-mode">edit</span>}
      </div>
    ) : null,
}))

function renderHome() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={["/homepage/home"]}>
        <HomeSection />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

const unconfiguredResponse: ActivityFeedResponse = {
  items: [],
  sources: {
    listenbrainz: { configured: false, status: "unconfigured" },
    steam: { configured: false, status: "unconfigured" },
    anilist: { configured: false, status: "unconfigured" },
  },
}

const sampleInProgressLog: Log = {
  id: "log-1",
  status: "in progress",
  rating: null,
  notes: "",
  logged_at: "2026-12-20T10:00:00.000Z",
  entryCount: 1,
  entries: [
    {
      id: "entry-1",
      logId: "log-1",
      startedAt: "2026-12-20T00:00:00.000Z",
      finishedAt: null,
      progressEpisodes: 5,
      progressChapters: null,
      progressVolumes: null,
      name: null,
      note: null,
      edition: null,
      created_at: "2026-12-20T10:00:00.000Z",
    },
  ],
  media: {
    id: "media-1",
    userId: "u1",
    title: "Frieren: Beyond Journey's End",
    mediaType: { id: "mt-anime", name: "anime", created_at: "2026-01-01T00:00:00.000Z", userId: null },
    creator: null,
    year: 2023,
    description: null,
    imageUrl: null,
    created_at: "2026-12-20T10:00:00.000Z",
  },
}

describe("HomeSection", () => {
  beforeEach(() => {
    fetchLogsMock.mockReset()
    fetchRecentActivityMock.mockReset()
    fetchLogsMock.mockResolvedValue([])
    fetchRecentActivityMock.mockResolvedValue(unconfiguredResponse)
  })

  it("renders setup prompt linking to Settings when all 3 sources are unconfigured", async () => {
    renderHome()

    expect(
      await screen.findByText(/Connect ListenBrainz, Steam, or AniList to see your recent activity here\./i)
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /Connect handles in Settings/i })).toBeInTheDocument()
  })

  it("renders the In progress shelf when the user has in progress logs", async () => {
    fetchLogsMock.mockResolvedValue([sampleInProgressLog])

    renderHome()

    const heading = await screen.findByRole("heading", { name: "In progress" })
    const shelf = heading.closest("section")!
    expect(within(shelf).getByText("Frieren: Beyond Journey's End")).toBeInTheDocument()
    expect(within(shelf).getByText("Ep 5")).toBeInTheDocument()

    fireEvent.click(within(shelf).getByRole("button", { name: /Frieren: Beyond Journey's End/i }))
    expect(await screen.findByRole("dialog", { name: "Log journal dialog" })).toBeInTheDocument()
    expect(screen.getByTestId("dialog-media-title")).toHaveTextContent("Frieren: Beyond Journey's End")
    expect(screen.getByTestId("dialog-mode")).toHaveTextContent("edit")
  })

  it("hides alreadyLogged items by default and reveals them when Show logged is toggled on", async () => {
    fetchRecentActivityMock.mockResolvedValue({
      items: [
        {
          id: "lb:1",
          source: "listenbrainz",
          mediaType: "music",
          subtype: "album",
          title: "Unlogged Album",
          creator: "Artist A",
          year: "2025",
          imageUrl: null,
          externalId: { provider: "musicbrainz", id: "mbid-1" },
          activityAt: "2026-12-26T10:00:00.000Z",
          subtitle: "4 listens",
          alreadyLogged: false,
          mediaResult: {
            source: "musicbrainz",
            mediaType: "music",
            subtype: "album",
            sourceId: "mbid-1",
            title: "Unlogged Album",
            creator: "Artist A",
            year: "2025",
          },
        },
        {
          id: "anilist:anime-2",
          source: "anilist",
          mediaType: "anime",
          title: "Already Logged Anime",
          creator: null,
          year: "2024",
          imageUrl: null,
          externalId: { provider: "anilist", id: "anime-2" },
          activityAt: "2026-12-25T10:00:00.000Z",
          subtitle: "Ep 8 · Watching",
          alreadyLogged: true,
          mediaResult: {
            source: "anilist",
            mediaType: "anime",
            sourceId: "anime-2",
            title: "Already Logged Anime",
            year: "2024",
          },
        },
      ],
      sources: {
        listenbrainz: { configured: true, status: "ok" },
        steam: { configured: false, status: "unconfigured" },
        anilist: { configured: true, status: "ok" },
      },
    })

    renderHome()

    expect(await screen.findByText("Unlogged Album")).toBeInTheDocument()
    expect(screen.queryByText("Already Logged Anime")).not.toBeInTheDocument()

    const showLoggedSwitch = screen.getByRole("switch", { name: "Show logged" })
    expect(showLoggedSwitch).toHaveAttribute("aria-checked", "false")
    fireEvent.click(showLoggedSwitch)

    expect(screen.getByText("Already Logged Anime")).toBeInTheDocument()
    expect(screen.getByText("Logged")).toBeInTheDocument()
  })

  it("shows missing_key notice with API Keys link while still rendering items from healthy sources", async () => {
    fetchRecentActivityMock.mockResolvedValue({
      items: [
        {
          id: "anilist:anime-99",
          source: "anilist",
          mediaType: "anime",
          title: "Healthy Source Anime",
          creator: null,
          year: "2026",
          imageUrl: null,
          externalId: { provider: "anilist", id: "anime-99" },
          activityAt: "2026-12-26T09:00:00.000Z",
          subtitle: "Ep 3 · Watching",
          alreadyLogged: false,
          mediaResult: {
            source: "anilist",
            mediaType: "anime",
            sourceId: "anime-99",
            title: "Healthy Source Anime",
            year: "2026",
          },
        },
      ],
      sources: {
        listenbrainz: { configured: false, status: "unconfigured" },
        steam: {
          configured: true,
          status: "missing_key",
          error: "Add a Steam API key in Settings → API Keys",
        },
        anilist: { configured: true, status: "ok" },
      },
    })

    renderHome()

    expect(await screen.findByText("Healthy Source Anime")).toBeInTheDocument()
    const status = screen.getByRole("status")
    expect(status).toHaveTextContent(/Steam/i)
    expect(status).toHaveTextContent(/Add a Steam API key in Settings → API Keys/i)
    const apiKeysLink = within(status).getByRole("link", { name: /Open API Keys/i })
    expect(apiKeysLink).toHaveAttribute("href", "/homepage/settings?tab=apiKeys")
  })

  it("opens LogJournalDialog pre-filled with the item title when clicking Log", async () => {
    fetchRecentActivityMock.mockResolvedValue({
      items: [
        {
          id: "steam:620",
          source: "steam",
          mediaType: "game",
          title: "Portal 2",
          creator: null,
          year: "2011",
          imageUrl: null,
          externalId: { provider: "steam", id: "620" },
          activityAt: null,
          subtitle: "2.4h past 2 weeks",
          alreadyLogged: false,
          mediaResult: {
            source: "steam",
            mediaType: "game",
            sourceId: "620",
            title: "Portal 2",
            year: "2011",
          },
        },
      ],
      sources: {
        listenbrainz: { configured: false, status: "unconfigured" },
        steam: { configured: true, status: "ok" },
        anilist: { configured: false, status: "unconfigured" },
      },
    })

    renderHome()

    expect(await screen.findByText("Portal 2")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Log" }))

    expect(await screen.findByRole("dialog", { name: "Log journal dialog" })).toBeInTheDocument()
    expect(screen.getByTestId("dialog-media-title")).toHaveTextContent("Portal 2")
  })

  it("shows caught-up state and hidden-logged hint for a healthy source even when another source has missing_key", async () => {
    fetchRecentActivityMock.mockResolvedValue({
      items: [
        {
          id: "anilist:anime-10",
          source: "anilist",
          mediaType: "anime",
          title: "Logged Anime",
          creator: null,
          year: "2025",
          imageUrl: null,
          externalId: { provider: "anilist", id: "anime-10" },
          activityAt: "2026-12-26T08:00:00.000Z",
          subtitle: "Ep 12 · Completed",
          alreadyLogged: true,
          mediaResult: {
            source: "anilist",
            mediaType: "anime",
            sourceId: "anime-10",
            title: "Logged Anime",
            year: "2025",
          },
        },
      ],
      sources: {
        listenbrainz: { configured: false, status: "unconfigured" },
        steam: {
          configured: true,
          status: "missing_key",
          error: "Add a Steam API key in Settings → API Keys",
        },
        anilist: { configured: true, status: "ok" },
      },
    })

    renderHome()

    // On All: both the Steam notice and the caught-up card + hidden-logged hint appear
    expect(await screen.findByText(/You're all caught up — nothing new to log\./i)).toBeInTheDocument()
    expect(screen.getByText(/1 already-logged item is hidden/i)).toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent(/Steam/i)

    // Filtering to the healthy source hides the Steam notice and keeps caught-up state
    fireEvent.click(screen.getByRole("button", { name: "AniList" }))
    expect(screen.getByText(/You're all caught up — nothing new to log\./i)).toBeInTheDocument()
    expect(screen.getByText(/1 already-logged item is hidden/i)).toBeInTheDocument()
    expect(screen.queryByRole("status")).not.toBeInTheDocument()
  })

  it("opens the matched log in edit mode when clicking Edit on an alreadyLogged activity item", async () => {
    const matchedLog: Log = {
      ...sampleInProgressLog,
      id: "log-matched-99",
      status: "completed",
      media: {
        ...sampleInProgressLog.media,
        id: "media-matched-99",
        title: "Clair de Lune",
        mediaType: { id: "mt-music", name: "music", created_at: "2026-01-01T00:00:00.000Z", userId: null },
        subtype: "track",
      },
    }
    fetchLogsMock.mockResolvedValue([matchedLog])
    fetchRecentActivityMock.mockResolvedValue({
      items: [
        {
          id: "lb:rec-clair",
          source: "listenbrainz",
          mediaType: "music",
          subtype: "track",
          title: "Clair de Lune",
          creator: "Claude Debussy",
          year: null,
          imageUrl: null,
          externalId: { provider: "musicbrainz", id: "rec-clair" },
          activityAt: "2026-12-26T10:00:00.000Z",
          subtitle: "3 listens",
          alreadyLogged: true,
          matchedLogId: "log-matched-99",
          mediaResult: {
            source: "musicbrainz",
            mediaType: "music",
            subtype: "track",
            sourceId: "rec-clair",
            title: "Clair de Lune",
            creator: "Claude Debussy",
          },
        },
      ],
      sources: {
        listenbrainz: { configured: true, status: "ok" },
        steam: { configured: false, status: "unconfigured" },
        anilist: { configured: false, status: "unconfigured" },
      },
    })

    renderHome()

    fireEvent.click(await screen.findByRole("switch", { name: "Show logged" }))
    fireEvent.click(await screen.findByRole("button", { name: "Edit" }))

    expect(await screen.findByRole("dialog", { name: "Log journal dialog" })).toBeInTheDocument()
    expect(screen.getByTestId("dialog-media-title")).toHaveTextContent("Clair de Lune")
    expect(screen.getByTestId("dialog-mode")).toHaveTextContent("edit")
  })

  it("renders up to 10 items in the In progress shelf", async () => {
    const logs: Log[] = Array.from({ length: 12 }, (_, idx) => ({
      ...sampleInProgressLog,
      id: `log-${idx + 1}`,
      logged_at: new Date(Date.UTC(2026, 11, 20 - idx)).toISOString(),
      entries: [],
      entryCount: 0,
      media: {
        ...sampleInProgressLog.media,
        id: `media-${idx + 1}`,
        title: `Show ${idx + 1}`,
      },
    }))
    fetchLogsMock.mockResolvedValue(logs)

    renderHome()

    const heading = await screen.findByRole("heading", { name: "In progress" })
    const shelf = heading.closest("section")!
    const buttons = within(shelf).getAllByRole("button")
    expect(buttons).toHaveLength(10)
    expect(within(shelf).getByRole("link", { name: /View all/i })).toBeInTheDocument()
  })
})
