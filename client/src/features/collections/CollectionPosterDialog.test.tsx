// @vitest-environment jsdom
import { describe, expect, test, vi, beforeEach } from "vitest"
import { render, screen, fireEvent, waitFor } from "@testing-library/react"
import { CollectionPosterDialog } from "./CollectionPosterDialog"
import type { CollectionDetail } from "@/types/mainTypes"

vi.mock("@/lib/exportCanvas", async () => {
  const actual = await vi.importActual<typeof import("@/lib/exportCanvas")>("@/lib/exportCanvas")
  return {
    ...actual,
    loadCoverImages: vi.fn(async () => new Map()),
    downloadCanvasPng: vi.fn(),
  }
})

import { downloadCanvasPng, loadCoverImages } from "@/lib/exportCanvas"

function makeCollection(ranked: boolean): CollectionDetail {
  return {
    id: "col-1",
    name: "Best Sci-Fi",
    description: "Essential sci-fi picks.",
    ranked,
    created_at: "2026-10-01T00:00:00.000Z",
    updated_at: "2026-10-15T00:00:00.000Z",
    items: [
      {
        position: 0,
        added_at: "2026-10-01T12:00:00.000Z",
        log: {
          id: "l1",
          status: "completed",
          rating: 95,
          notes: "",
          logged_at: "2026-10-01T12:00:00.000Z",
          entries: [],
          entryCount: 0,
          media: {
            id: "m1",
            userId: "u1",
            title: "Dune",
            description: null,
            imageUrl: "https://example.com/dune.jpg",
            created_at: "2026-01-01T00:00:00.000Z",
            mediaType: { id: "mt1", name: "book", created_at: "2026-01-01T00:00:00.000Z", userId: null },
          },
        },
      },
      {
        position: 1,
        added_at: "2026-10-02T12:00:00.000Z",
        log: {
          id: "l2",
          status: "completed",
          rating: 92,
          notes: "",
          logged_at: "2026-10-02T12:00:00.000Z",
          entries: [],
          entryCount: 0,
          media: {
            id: "m2",
            userId: "u1",
            title: "Arrival",
            description: null,
            imageUrl: null,
            created_at: "2026-01-01T00:00:00.000Z",
            mediaType: { id: "mt2", name: "movie", created_at: "2026-01-01T00:00:00.000Z", userId: null },
          },
        },
      },
    ],
  }
}

describe("CollectionPosterDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as unknown as typeof HTMLCanvasElement.prototype.getContext
  })

  test("renders grid/theme controls and checkboxes with rank badges defaulting to collection.ranked", async () => {
    const { rerender } = render(
      <CollectionPosterDialog
        open
        onOpenChange={() => {}}
        collection={makeCollection(true)}
        username="alice"
      />,
    )

    expect(screen.getByText("Export collection poster")).toBeTruthy()
    expect(screen.getByRole("button", { name: "Auto" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "3×3" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "4×4" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "5×5" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Crop" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Fit" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Paper" })).toBeTruthy()
    expect(screen.getByRole("button", { name: "Lamplight" })).toBeTruthy()

    const titlesCheckbox = screen.getByLabelText("Show titles") as HTMLInputElement
    const ratingsCheckbox = screen.getByLabelText("Show ratings") as HTMLInputElement
    const ranksCheckbox = screen.getByLabelText("Show rank badges") as HTMLInputElement

    expect(titlesCheckbox.checked).toBe(true)
    expect(ratingsCheckbox.checked).toBe(true)
    expect(ranksCheckbox.checked).toBe(true)

    rerender(
      <CollectionPosterDialog
        open
        onOpenChange={() => {}}
        collection={makeCollection(false)}
        username="alice"
      />,
    )

    await waitFor(() => {
      expect((screen.getByLabelText("Show rank badges") as HTMLInputElement).checked).toBe(false)
    })
  })

  test("toggles grid, theme, and display checkboxes without refetching images and downloads PNG", async () => {
    render(
      <CollectionPosterDialog
        open
        onOpenChange={() => {}}
        collection={makeCollection(true)}
        username="alice"
      />,
    )

    await waitFor(() => {
      expect(loadCoverImages).toHaveBeenCalledTimes(1)
    })

    fireEvent.click(screen.getByRole("button", { name: "3×3" }))
    expect(screen.getByRole("button", { name: "3×3" }).getAttribute("aria-pressed")).toBe("true")

    expect(screen.getByRole("button", { name: "Crop" }).getAttribute("aria-pressed")).toBe("true")
    fireEvent.click(screen.getByRole("button", { name: "Fit" }))
    expect(screen.getByRole("button", { name: "Fit" }).getAttribute("aria-pressed")).toBe("true")

    fireEvent.click(screen.getByRole("button", { name: "Lamplight" }))
    expect(screen.getByRole("button", { name: "Lamplight" }).getAttribute("aria-pressed")).toBe("true")

    fireEvent.click(screen.getByLabelText("Show titles"))
    expect((screen.getByLabelText("Show titles") as HTMLInputElement).checked).toBe(false)

    fireEvent.click(screen.getByLabelText("Show ratings"))
    expect((screen.getByLabelText("Show ratings") as HTMLInputElement).checked).toBe(false)

    fireEvent.click(screen.getByLabelText("Show rank badges"))
    expect((screen.getByLabelText("Show rank badges") as HTMLInputElement).checked).toBe(false)

    // Toggling options must not refetch cover images
    expect(loadCoverImages).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole("button", { name: /Download PNG/i }))
    await waitFor(() => {
      expect(downloadCanvasPng).toHaveBeenCalledTimes(1)
    })
    expect((downloadCanvasPng as ReturnType<typeof vi.fn>).mock.calls[0][1]).toBe(
      "collection-best-sci-fi.png",
    )
  })
})
