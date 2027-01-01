// @vitest-environment jsdom
import { describe, expect, test, vi, beforeEach } from "vitest"
import { render, screen, fireEvent, waitFor } from "@testing-library/react"
import { StatsRecapDialog } from "./StatsRecapDialog"
import type { StatLog } from "@/lib/stats"

vi.mock("@/lib/exportCanvas", async () => {
  const actual = await vi.importActual<typeof import("@/lib/exportCanvas")>("@/lib/exportCanvas")
  return {
    ...actual,
    loadCoverImages: vi.fn(async () => new Map()),
    downloadCanvasPng: vi.fn(),
  }
})

import { downloadCanvasPng, loadCoverImages } from "@/lib/exportCanvas"

const sampleLogs: StatLog[] = [
  {
    id: "1",
    status: "completed",
    rating: 88,
    logged_at: "2026-10-10T12:00:00Z",
    media: {
      id: "m1",
      title: "Piranesi",
      creator: "Susanna Clarke",
      imageUrl: "https://example.com/piranesi.jpg",
      details: { pageCount: 272 },
      mediaType: { name: "book" },
    },
  },
  {
    id: "2",
    status: "completed",
    rating: 92,
    logged_at: "2026-10-12T12:00:00Z",
    media: {
      id: "m2",
      title: "Arrival",
      creator: "Denis Villeneuve",
      imageUrl: "https://example.com/arrival.jpg",
      details: { runtime: 116 },
      mediaType: { name: "movie" },
    },
  },
  {
    id: "3",
    status: "completed",
    rating: 95,
    logged_at: "2026-10-14T12:00:00Z",
    media: {
      id: "m3",
      title: "In Rainbows",
      creator: "Radiohead",
      subtype: "album",
      mediaType: { name: "music" },
    },
  },
  {
    id: "4",
    status: "completed",
    rating: 90,
    logged_at: "2026-10-16T12:00:00Z",
    media: {
      id: "m4",
      title: "Weird Fishes",
      creator: "Radiohead",
      subtype: "track",
      mediaType: { name: "music" },
    },
  },
]

describe("StatsRecapDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext
  })

  test("renders controls, toggles format/theme, and triggers PNG download", async () => {
    render(
      <StatsRecapDialog
        open
        onOpenChange={() => {}}
        logs={sampleLogs}
        range={{ mode: "year", year: 2026 }}
        defaultType="all"
        username="alice"
      />,
    )

    expect(screen.getByText("Export recap card")).toBeTruthy()
    expect(screen.getByLabelText("Card scope")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Square (1:1)" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Story (9:16)" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Crop" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Fit" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Paper" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Lamplight" })).toBeTruthy()

    // Switch format to Story
    fireEvent.click(screen.getByRole("button", { name: "Story (9:16)" }))
    expect(screen.getByRole("button", { name: "Story (9:16)" }).getAttribute("aria-pressed")).toBe("true")

    // Switch cover fit to Fit
    expect(screen.getByRole("button", { name: "Crop" }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(screen.getByRole("button", { name: "Fit" }))
    expect(screen.getByRole("button", { name: "Fit" }).getAttribute("aria-pressed")).toBe("true")

    // Switch theme to Lamplight
    fireEvent.click(screen.getByRole("button", { name: "Lamplight" }))
    expect(screen.getByRole("button", { name: "Lamplight" }).getAttribute("aria-pressed")).toBe("true")

    // Click download
    fireEvent.click(screen.getByRole("button", { name: /Download PNG/i }))
    await waitFor(() => {
      expect(downloadCanvasPng).toHaveBeenCalledTimes(1)
    })
    expect((downloadCanvasPng as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBe(
      "recap-all-y-2026-story.png",
    )
  })

  test("switches scope to a specific media type", async () => {
    render(
      <StatsRecapDialog
        open
        onOpenChange={() => {}}
        logs={sampleLogs}
        range={{ mode: "year", year: 2026 }}
        defaultType="book"
        username="alice"
      />,
    )

    const scopeTrigger = screen.getByLabelText("Card scope")
    expect(scopeTrigger.textContent).toContain("Book")
    expect(screen.queryByRole("group", { name: "Music filter" })).toBeNull()

    fireEvent.click(screen.getByRole("button", { name: /Download PNG/i }))
    await waitFor(() => {
      expect(downloadCanvasPng).toHaveBeenCalledTimes(1)
    })
    expect((downloadCanvasPng as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBe(
      "recap-book-y-2026-square.png",
    )
  })

  test("toggles Show titles and Show ratings without refetching covers", async () => {
    render(
      <StatsRecapDialog
        open
        onOpenChange={() => {}}
        logs={sampleLogs}
        range={{ mode: "year", year: 2026 }}
        defaultType="all"
        username="alice"
      />,
    )

    await waitFor(() => {
      expect(loadCoverImages).toHaveBeenCalledTimes(1)
    })

    const titlesCheckbox = screen.getByLabelText("Show titles") as HTMLInputElement
    const ratingsCheckbox = screen.getByLabelText("Show ratings") as HTMLInputElement

    expect(titlesCheckbox.checked).toBe(true)
    expect(ratingsCheckbox.checked).toBe(true)
    expect(screen.queryByLabelText("Show rank badges")).toBeNull()

    fireEvent.click(titlesCheckbox)
    fireEvent.click(ratingsCheckbox)

    expect(titlesCheckbox.checked).toBe(false)
    expect(ratingsCheckbox.checked).toBe(false)
    expect(loadCoverImages).toHaveBeenCalledTimes(1)
  })

  test("shows Music filter when defaultType is music and updates filename", async () => {
    render(
      <StatsRecapDialog
        open
        onOpenChange={() => {}}
        logs={sampleLogs}
        range={{ mode: "year", year: 2026 }}
        defaultType="music"
        username="alice"
      />,
    )

    expect(screen.getByRole("button", { name: "All" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Albums" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Tracks" })).toBeTruthy()

    fireEvent.click(screen.getByRole("button", { name: "Tracks" }))
    expect(screen.getByRole("button", { name: "Tracks" }).getAttribute("aria-pressed")).toBe("true")

    fireEvent.click(screen.getByRole("button", { name: /Download PNG/i }))
    await waitFor(() => {
      expect(downloadCanvasPng).toHaveBeenCalledTimes(1)
    })
    expect((downloadCanvasPng as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBe(
      "recap-music-track-y-2026-square.png",
    )
  })
})
