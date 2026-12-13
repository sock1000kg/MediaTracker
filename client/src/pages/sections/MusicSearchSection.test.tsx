// @vitest-environment jsdom
import { MUSIC_SEARCH_PLACEHOLDER } from "@/lib/searchQuery"
import { describe, expect, it, vi, beforeEach } from "vitest"
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { renderWithProviders } from "@/test/render"
import MusicSearchSection from "./MusicSearchSection"
import * as searchApi from "@/api/search"
import * as logsApi from "@/api/logs"
import * as mediaApi from "@/api/media"
import type { MusicResult, MusicTrackResult } from "@/types/search"

vi.mock("@/api/search")
vi.mock("@/api/logs", () => ({
  fetchLogs: vi.fn().mockResolvedValue([]),
  editLog: vi.fn().mockResolvedValue({}),
}))
vi.mock("@/api/media", () => ({
  fetchMedias: vi.fn().mockResolvedValue([]),
  createMediaAndLog: vi.fn().mockResolvedValue({}),
  getMediaChildren: vi.fn().mockResolvedValue({ children: [] }),
}))
vi.mock("@/api/user", () => ({
  fetchMe: vi.fn().mockResolvedValue({ preferences: {} }),
  updatePreferences: vi.fn().mockResolvedValue({}),
}))

describe("MusicSearchSection component", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
  })

  const lovelessRgId = "11111111-1111-1111-1111-111111111111"

  const mockAlbum: MusicResult = {
    source: "musicbrainz",
    mediaType: "music",
    sourceId: lovelessRgId,
    title: "Loveless",
    creator: "my bloody valentine",
    year: "1991",
    imageUrl: "https://cover.jpg",
    description: "Classic album",
    subtype: "album",
    details: { mbReleaseGroupId: lovelessRgId, format: "EP" },
    externalIds: [{ provider: "musicbrainz", id: lovelessRgId }],
    inLibrary: false,
  }

  const mockTracks: MusicTrackResult[] = [
    {
      source: "musicbrainz",
      mediaType: "music",
      subtype: "track",
      sourceId: "track-1",
      title: "Only Shallow",
      creator: "my bloody valentine",
      year: "1991",
      imageUrl: null,
      details: {
        durationSec: 257,
      },
      inLibrary: false,
      myLog: null,
    },
    {
      source: "musicbrainz",
      mediaType: "music",
      subtype: "track",
      sourceId: "track-2",
      title: "Loomer",
      creator: "my bloody valentine",
      year: "1991",
      imageUrl: null,
      details: {
        durationSec: 158,
      },
      inLibrary: false,
      myLog: null,
    },
  ]

  it("credits MusicBrainz for data and the Cover Art Archive for covers, each with its own link", () => {
    renderWithProviders(<MusicSearchSection />)
    expect(screen.getByRole("link", { name: "Data from MusicBrainz" })).toHaveAttribute("href", "https://musicbrainz.org")
    expect(screen.getByRole("link", { name: "Covers from the Cover Art Archive" })).toHaveAttribute("href", "https://coverartarchive.org")
  })

  it("expands tracks once with aria-expanded toggle and shows + Log / Edit buttons", async () => {
    const user = userEvent.setup()

    vi.mocked(searchApi.searchAlbums).mockResolvedValue({
      results: [mockAlbum],
      nextStartIndex: null,
    })
    vi.mocked(searchApi.getAlbumTracks).mockResolvedValue({
      album: mockAlbum,
      tracks: [
        mockTracks[0],
        {
          ...mockTracks[1],
          inLibrary: true,
          myLog: { id: "log-track-2", rating: 92, status: "completed", entryCount: 1 },
        },
      ],
      provider: "musicbrainz",
    })

    renderWithProviders(<MusicSearchSection />)

    const input = screen.getByPlaceholderText(MUSIC_SEARCH_PLACEHOLDER)
    await user.type(input, "Loveless{enter}")

    await waitFor(() => {
      expect(screen.getByText("Loveless")).toBeInTheDocument()
      expect(screen.getByText("my bloody valentine · 1991")).toBeInTheDocument()
      expect(screen.getByText(/EP/)).toBeInTheDocument()
    })

    const tracksBtn = screen.getByRole("button", { name: /tracks/i })
    expect(tracksBtn).toHaveAttribute("aria-expanded", "false")
    expect(searchApi.getAlbumTracks).not.toHaveBeenCalled()

    // Expand
    await user.click(tracksBtn)
    expect(tracksBtn).toHaveAttribute("aria-expanded", "true")

    await waitFor(() => {
      expect(screen.getByText("1. Only Shallow")).toBeInTheDocument()
      expect(screen.getByText("2. Loomer")).toBeInTheDocument()
    })

    const trackRow1 = screen.getByText("1. Only Shallow").closest("li")!
    const trackRow2 = screen.getByText("2. Loomer").closest("li")!
    expect(within(trackRow1).getByRole("button", { name: "+ Log" })).toBeInTheDocument()
    expect(within(trackRow2).getByRole("button", { name: "Edit" })).toBeInTheDocument()

    expect(searchApi.getAlbumTracks).toHaveBeenCalledTimes(1)
    expect(searchApi.getAlbumTracks).toHaveBeenCalledWith({
      artist: "my bloody valentine",
      album: "Loveless",
      releaseGroupId: lovelessRgId,
    })

    // Collapse
    await user.click(tracksBtn)
    expect(tracksBtn).toHaveAttribute("aria-expanded", "false")
    expect(searchApi.getAlbumTracks).toHaveBeenCalledTimes(1)
  })

  it("opens journal dialog for a track with parent album and does not refetch getAlbumTracks on save", async () => {
    const user = userEvent.setup()

    vi.mocked(searchApi.searchAlbums).mockResolvedValue({
      results: [mockAlbum],
      nextStartIndex: null,
    })
    vi.mocked(searchApi.getAlbumTracks).mockResolvedValue({
      album: mockAlbum,
      tracks: mockTracks,
      provider: "musicbrainz",
    })
    vi.mocked(mediaApi.createMediaAndLog).mockResolvedValue({
      id: "018f0000-0000-7000-8000-000000000101",
      rating: 100,
      status: "completed",
    } as never)

    renderWithProviders(<MusicSearchSection />)

    await user.type(screen.getByPlaceholderText(MUSIC_SEARCH_PLACEHOLDER), "Loveless{enter}")
    await waitFor(() => {
      expect(screen.getByText("Loveless")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: /tracks/i }))
    await waitFor(() => {
      expect(screen.getByText("1. Only Shallow")).toBeInTheDocument()
    })
    expect(searchApi.getAlbumTracks).toHaveBeenCalledTimes(1)

    const trackRow = screen.getByText("1. Only Shallow").closest("li")!
    await user.click(within(trackRow).getByRole("button", { name: "+ Log" }))

    const dialog = await screen.findByRole("dialog")
    expect(within(dialog).getByText(/Only Shallow/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole("button", { name: "Save" }))

    await waitFor(() => {
      expect(mediaApi.createMediaAndLog).toHaveBeenCalledWith(
        expect.objectContaining({
          title: "Only Shallow",
          sourceId: "track-1",
          mediaType: "music",
        }),
        expect.anything(),
        expect.objectContaining({
          title: "Loveless",
          sourceId: lovelessRgId,
        }),
        null
      )
    })

    // Logging a track must NOT invalidate or refetch MusicBrainz tracklists
    expect(searchApi.getAlbumTracks).toHaveBeenCalledTimes(1)
  })

  it("renders expanded tracks cleanly in grid mode for both unlogged and logged albums", async () => {
    const user = userEvent.setup()

    vi.mocked(searchApi.searchAlbums).mockResolvedValue({
      results: [mockAlbum],
      nextStartIndex: null,
    })
    vi.mocked(searchApi.getAlbumTracks).mockResolvedValue({
      album: mockAlbum,
      tracks: mockTracks,
      provider: "musicbrainz",
    })

    renderWithProviders(<MusicSearchSection />)

    await user.type(screen.getByPlaceholderText(MUSIC_SEARCH_PLACEHOLDER), "Loveless{enter}")
    await waitFor(() => {
      expect(screen.getByText("Loveless")).toBeInTheDocument()
    })

    await user.click(screen.getByRole("button", { name: /grid/i }))

    const tracksBtn = screen.getByRole("button", { name: /tracks/i })
    await user.click(tracksBtn)

    await waitFor(() => {
      expect(screen.getByText("1. Only Shallow")).toBeInTheDocument()
      expect(screen.getByText("2. Loomer")).toBeInTheDocument()
    })

    // Unlogged album shows "+ Log" action button outside the Tracks button
    expect(screen.getAllByRole("button", { name: "+ Log" }).length).toBeGreaterThanOrEqual(1)

    // Logged album shows "Logged" badge and "Edit log" button while keeping expanded tracks visible
    vi.mocked(logsApi.fetchLogs).mockResolvedValue([
      {
        id: "log-album-1",
        rating: 95,
        status: "completed",
        notes: "",
        logged_at: "2024-01-01T00:00:00.000Z",
        entries: [],
        entryCount: 1,
        tags: [],
        media: {
          id: "media-album-1",
          userId: "user-1",
          title: "Loveless",
          creator: "my bloody valentine",
          year: 1991,
          provider: "musicbrainz",
          providerId: lovelessRgId,
          imageUrl: "https://cover.jpg",
          description: null,
          created_at: "2024-01-01T00:00:00.000Z",
          parentId: null,
          position: null,
          mediaType: {
            id: "mt-music",
            userId: "user-1",
            name: "music",
            created_at: "2024-01-01T00:00:00.000Z",
          },
          subtype: "album",
          details: {},
        },
      },
    ])

    // Trigger log on album and verify getAlbumTracks is still not refetched
    await user.click(screen.getAllByRole("button", { name: "+ Log" }).at(-1)!)
    const dialog = await screen.findByRole("dialog")
    await user.click(within(dialog).getByRole("button", { name: "Save" }))

    await waitFor(() => {
      expect(screen.getByText("Logged")).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "Edit log" })).toBeInTheDocument()
    })
    expect(screen.getByText("1. Only Shallow")).toBeInTheDocument()
    expect(searchApi.getAlbumTracks).toHaveBeenCalledTimes(1)
  })
})
