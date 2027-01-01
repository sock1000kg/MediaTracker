// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { renderWithProviders } from "@/test/render"
import { ReassignMediaDialog } from "./ReassignMediaDialog"
import * as searchApi from "@/api/search"
import * as logsApi from "@/api/logs"
import * as mediaApi from "@/api/media"
import type { Log, Media } from "@/types/mainTypes"
import type { BookResult, GameResult, MovieResult, MusicResult } from "@/types/search"

vi.mock("@/api/search")
vi.mock("@/api/logs")
vi.mock("@/api/media")

const makeLog = (mediaOver: Partial<Log["media"]> = {}): Log => ({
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
    ...mediaOver,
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

function renderDialog(
  log: Log = makeLog(),
  onOpenChange = vi.fn(),
  onReassigned = vi.fn()
) {
  const utils = renderWithProviders(
    <ReassignMediaDialog log={log} open onOpenChange={onOpenChange} onReassigned={onReassigned} />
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
    expect(searchApi.searchMovies).toHaveBeenCalledWith("Heat", 1, {}, expect.any(AbortSignal))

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
      expect(searchApi.searchMovies).toHaveBeenLastCalledWith("Heat Wave", 1, { year: 1995 }, expect.any(AbortSignal))
    )
  })

  it("searches books via searchBooks without a Year input and reassigns with the selected BookResult", async () => {
    const user = userEvent.setup()
    const currentBook: BookResult = {
      source: "openlibrary",
      mediaType: "book",
      sourceId: "/works/OL1W",
      title: "Dune",
      year: "1965",
    }
    const otherBook: BookResult = {
      source: "openlibrary",
      mediaType: "book",
      sourceId: "/works/OL2W",
      title: "Dune Messiah",
      year: "1969",
    }
    vi.mocked(searchApi.searchBooks).mockResolvedValue({
      results: [currentBook, otherBook],
      nextStartIndex: null,
    })

    const bookLog = makeLog({
      title: "Dune",
      mediaType: { name: "book" } as Log["media"]["mediaType"],
      provider: "openlibrary",
      providerId: "/works/OL-PRIMARY",
      externalIds: [{ provider: "openlibrary", externalId: "/works/OL1W" }],
    })
    renderDialog(bookLog)

    expect(screen.queryByLabelText("Year")).not.toBeInTheDocument()
    expect(screen.getByLabelText("Title")).toHaveValue("Dune")

    expect(await screen.findByText("Dune Messiah")).toBeInTheDocument()
    expect(searchApi.searchBooks).toHaveBeenCalledWith("Dune", 1, {}, expect.any(AbortSignal))
    expect(screen.getByRole("button", { name: "Current" })).toBeDisabled()

    await user.click(screen.getByRole("button", { name: "Select" }))

    await waitFor(() =>
      expect(logsApi.reassignLogMedia).toHaveBeenCalledWith(
        "log-1",
        expect.objectContaining({ source: "openlibrary", sourceId: "/works/OL2W", mediaType: "book" })
      )
    )
  })

  it("dispatches music track logs to searchTracks and music album logs to searchAlbums", async () => {
    const trackResult: MusicResult = {
      source: "musicbrainz",
      mediaType: "music",
      subtype: "track",
      sourceId: "track-1",
      title: "Time",
    }
    const albumResult: MusicResult = {
      source: "musicbrainz",
      mediaType: "music",
      subtype: "album",
      sourceId: "album-1",
      title: "The Dark Side of the Moon",
    }
    vi.mocked(searchApi.searchTracks).mockResolvedValue({ results: [trackResult], nextStartIndex: null })
    vi.mocked(searchApi.searchAlbums).mockResolvedValue({ results: [albumResult], nextStartIndex: null })

    const { unmount } = renderDialog(
      makeLog({
        title: "Time",
        mediaType: { name: "music" } as Log["media"]["mediaType"],
        subtype: "track",
        provider: "musicbrainz",
        providerId: "other-track",
      })
    )
    expect(await screen.findByText("Time")).toBeInTheDocument()
    expect(searchApi.searchTracks).toHaveBeenCalledWith("Time", 1, expect.any(AbortSignal))
    expect(searchApi.searchAlbums).not.toHaveBeenCalled()
    unmount()

    renderDialog(
      makeLog({
        title: "The Dark Side of the Moon",
        mediaType: { name: "music" } as Log["media"]["mediaType"],
        subtype: "album",
        provider: "musicbrainz",
        providerId: "other-album",
      })
    )
    expect(await screen.findByText("The Dark Side of the Moon")).toBeInTheDocument()
    expect(searchApi.searchAlbums).toHaveBeenCalledWith(
      "The Dark Side of the Moon",
      1,
      expect.any(AbortSignal)
    )
  })

  it("dispatches game logs to searchGames without a Year input", async () => {
    const gameResult: GameResult = {
      source: "rawg",
      mediaType: "game",
      sourceId: "3498",
      title: "Grand Theft Auto V",
      year: "2013",
    }
    vi.mocked(searchApi.searchGames).mockResolvedValue({ results: [gameResult], nextStartIndex: null })

    renderDialog(
      makeLog({
        title: "GTA V",
        mediaType: { name: "game" } as Log["media"]["mediaType"],
        provider: "rawg",
        providerId: "other-game",
      })
    )

    expect(screen.queryByLabelText("Year")).not.toBeInTheDocument()
    expect(await screen.findByText("Grand Theft Auto V")).toBeInTheDocument()
    expect(searchApi.searchGames).toHaveBeenCalledWith("GTA V", 1, {}, expect.any(AbortSignal))
  })

  it("displays Open Library matched edition title and language while sending the original MediaResult on Select", async () => {
    const user = userEvent.setup()
    const olBook: BookResult = {
      title: "La Peste",
      creator: "Albert Camus",
      year: "1947",
      source: "openlibrary",
      sourceId: "/works/OL1230831W",
      mediaType: "book",
      edition: { title: "The Plague", language: "English" },
    }
    vi.mocked(searchApi.searchBooks).mockResolvedValue({
      results: [olBook],
      nextStartIndex: null,
    })

    const bookLog = makeLog({
      title: "The Plague",
      mediaType: { name: "book" } as Log["media"]["mediaType"],
      provider: "openlibrary",
      providerId: "/works/OL-OTHER",
    })
    renderDialog(bookLog)

    expect(await screen.findByText("La Peste")).toBeInTheDocument()
    expect(screen.getByText("Matched edition: The Plague (English)")).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Select" }))

    await waitFor(() =>
      expect(logsApi.reassignLogMedia).toHaveBeenCalledWith("log-1", olBook)
    )
  })

  it("switches to My custom media, filters same-type custom items live, disables Current, and reassigns with { mediaId }", async () => {
    const user = userEvent.setup()
    const customItems: Media[] = [
      {
        id: "media-1",
        userId: "user-1",
        title: "Current Custom Movie",
        creator: "Director A",
        year: 2020,
        description: null,
        created_at: "2026-01-01T00:00:00Z",
        mediaType: { id: "mt-movie", name: "movie" } as Media["mediaType"],
        provider: null,
        providerId: null,
      },
      {
        id: "custom-movie-2",
        userId: "user-1",
        title: "Director's Cut",
        creator: "Jane Doe",
        year: 2023,
        description: "Personal festival rip",
        created_at: "2026-01-01T00:00:00Z",
        mediaType: { id: "mt-movie", name: "movie" } as Media["mediaType"],
        provider: null,
        providerId: null,
        altTitles: [{ title: "Festival Edition", kind: "alternate" }],
      },
      {
        id: "custom-book-1",
        userId: "user-1",
        title: "My Custom Book",
        creator: "Author B",
        year: 2021,
        description: null,
        created_at: "2026-01-01T00:00:00Z",
        mediaType: { id: "mt-book", name: "book" } as Media["mediaType"],
        provider: null,
        providerId: null,
      },
      {
        id: "provider-movie-1",
        userId: "system",
        title: "Provider Movie Row",
        creator: "Studio C",
        year: 2022,
        description: null,
        created_at: "2026-01-01T00:00:00Z",
        mediaType: { id: "mt-movie", name: "movie" } as Media["mediaType"],
        provider: "tmdb",
        providerId: "999",
      },
    ]
    vi.mocked(mediaApi.fetchMedias).mockResolvedValue(customItems)

    renderDialog(makeLog({ id: "media-1", provider: null, providerId: null }))

    await user.click(screen.getByRole("button", { name: "My custom media" }))

    expect(screen.queryByLabelText("Year")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Search" })).not.toBeInTheDocument()

    expect(await screen.findByText("Director's Cut")).toBeInTheDocument()
    expect(screen.getByText("Current Custom Movie")).toBeInTheDocument()
    expect(screen.queryByText("My Custom Book")).not.toBeInTheDocument()
    expect(screen.queryByText("Provider Movie Row")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Current" })).toBeDisabled()

    const filterInput = screen.getByLabelText("Movie title")
    await user.type(filterInput, "festival")
    expect(screen.getByText("Director's Cut")).toBeInTheDocument()
    expect(screen.queryByText("Current Custom Movie")).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Select" }))

    await waitFor(() =>
      expect(logsApi.reassignLogMedia).toHaveBeenCalledWith("log-1", { mediaId: "custom-movie-2" })
    )
  })

  it("shows empty states in My custom media mode", async () => {
    const user = userEvent.setup()
    vi.mocked(mediaApi.fetchMedias).mockResolvedValue([])

    renderDialog()
    await user.click(screen.getByRole("button", { name: "My custom media" }))

    expect(
      await screen.findByText("No custom media of this type yet. Create one in Media first.")
    ).toBeInTheDocument()
  })
})
