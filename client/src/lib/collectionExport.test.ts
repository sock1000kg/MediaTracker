import { describe, expect, test, vi } from "vitest"
import {
  buildCollectionPosterData,
  renderCollectionPosterCanvas,
  resolvePosterGrid,
  type PosterGridMode,
} from "./collectionExport"
import type { CollectionDetail } from "@/types/mainTypes"

function makeCollection(count: number, overrides?: Partial<CollectionDetail>): CollectionDetail {
  return {
    id: "col-1",
    name: "Weekend Favorites",
    description: "A curated shelf of books and films.",
    ranked: true,
    created_at: "2026-10-01T00:00:00.000Z",
    updated_at: "2026-10-15T00:00:00.000Z",
    items: Array.from({ length: count }, (_, i) => ({
      position: i,
      added_at: `2026-10-${String((i % 28) + 1).padStart(2, "0")}T12:00:00.000Z`,
      log: {
        id: `log-${i + 1}`,
        status: "completed" as const,
        rating: i % 2 === 0 ? 80 + (i % 20) : null,
        notes: "",
        logged_at: "2026-10-15T12:00:00.000Z",
        entries: [],
        entryCount: 0,
        media: {
          id: `media-${i + 1}`,
          userId: "user-1",
          title: `Item Title ${i + 1}`,
          description: null,
          imageUrl: i % 3 === 0 ? `https://example.com/cover-${i + 1}.jpg` : null,
          created_at: "2026-10-01T00:00:00.000Z",
          mediaType: {
            id: "mt-1",
            name: i % 2 === 0 ? "book" : "movie",
            created_at: "2026-01-01T00:00:00.000Z",
            userId: null,
          },
        },
      },
    })),
    ...overrides,
  }
}

describe("resolvePosterGrid", () => {
  test("resolves fixed grid modes", () => {
    expect(resolvePosterGrid("3x3", 2)).toEqual({ cols: 3, rows: 3, maxItems: 9 })
    expect(resolvePosterGrid("4x4", 5)).toEqual({ cols: 4, rows: 4, maxItems: 16 })
    expect(resolvePosterGrid("5x5", 30)).toEqual({ cols: 5, rows: 5, maxItems: 25 })
  })

  test("resolves auto grid mode for 1, 3, 7, 14, and 22 items", () => {
    expect(resolvePosterGrid("auto", 1)).toEqual({ cols: 1, rows: 1, maxItems: 1 })
    expect(resolvePosterGrid("auto", 3)).toEqual({ cols: 2, rows: 2, maxItems: 4 })
    expect(resolvePosterGrid("auto", 7)).toEqual({ cols: 3, rows: 3, maxItems: 9 })
    expect(resolvePosterGrid("auto", 14)).toEqual({ cols: 4, rows: 4, maxItems: 16 })
    expect(resolvePosterGrid("auto", 22)).toEqual({ cols: 5, rows: 5, maxItems: 25 })
  })
})

describe("buildCollectionPosterData", () => {
  test("preserves item order, assigns 1-based ranks, and formats footer with and without username", () => {
    const collection = makeCollection(3, { description: "  Top three picks  " })

    const withUser = buildCollectionPosterData(collection, "alice")
    expect(withUser.title).toBe("Weekend Favorites")
    expect(withUser.description).toBe("Top three picks")
    expect(withUser.ranked).toBe(true)
    expect(withUser.totalCount).toBe(3)
    expect(withUser.footer).toBe("@alice · 3 items")
    expect(withUser.items.map((item) => item.rank)).toEqual([1, 2, 3])
    expect(withUser.items[0]).toEqual({
      id: "media-1",
      title: "Item Title 1",
      imageUrl: "https://example.com/cover-1.jpg",
      rating: 80,
      rank: 1,
      typeLabel: "book",
    })
    expect(withUser.items[1].rating).toBeNull()

    const withoutUser = buildCollectionPosterData(makeCollection(1), null)
    expect(withoutUser.footer).toBe("1 item")

    const withAtSign = buildCollectionPosterData(makeCollection(2), "@bob")
    expect(withAtSign.footer).toBe("@bob · 2 items")
  })
})

function createMockCanvas() {
  const rects: Array<{ x: number; y: number; w: number; h: number }> = []
  const texts: Array<{ text: string; x: number; y: number }> = []
  const noop = vi.fn()
  const gradient = { addColorStop: noop }

  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "top",
    globalAlpha: 1,
    shadowColor: "",
    shadowBlur: 0,
    shadowOffsetY: 0,
    imageSmoothingEnabled: true,
    save: noop,
    restore: noop,
    translate: noop,
    rotate: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    clip: noop,
    stroke: noop,
    fill: noop,
    strokeRect: noop,
    setLineDash: noop,
    drawImage: noop,
    createRadialGradient: vi.fn(() => gradient),
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
    fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
      rects.push({ x, y, w, h })
    }),
    fillText: vi.fn((text: string, x: number, y: number) => {
      texts.push({ text, x, y })
    }),
  }

  const canvas = {
    width: 0,
    height: 0,
    getContext: vi.fn(() => ctx),
  } as unknown as HTMLCanvasElement

  return { canvas, rects, texts }
}

describe("renderCollectionPosterCanvas layout boundaries", () => {
  const grids: PosterGridMode[] = ["auto", "3x3", "4x4", "5x5"]

  for (const grid of grids) {
    for (const showMeta of [true, false]) {
      test(`${grid} (meta=${showMeta}) keeps body above footerLineY and footer inside card`, () => {
        const data = buildCollectionPosterData(makeCollection(12), "alice")
        const { canvas, rects, texts } = createMockCanvas()

        renderCollectionPosterCanvas(canvas, data, new Map(), {
          theme: showMeta ? "light" : "dark",
          grid,
          showTitles: showMeta,
          showRatings: showMeta,
          showRanks: showMeta,
        })

        expect(canvas.width).toBe(1080)
        expect(canvas.height).toBeGreaterThanOrEqual(1080)

        const outerPad = 52
        const cardBottom = canvas.height - outerPad
        const footerLineY = cardBottom - 68

        // Footer divider must exist cleanly inside card
        expect(rects.some((r) => Math.abs(r.y - footerLineY) < 0.01 && r.h <= 2)).toBe(true)

        // Non-footer body rectangles stay above footerLineY
        const bodyRects = rects.filter((r) => {
          if (r.y === 0 && r.h === canvas.height) return false
          if (r.y >= footerLineY) return false
          return true
        })
        for (const r of bodyRects) {
          expect(r.y + r.h).toBeLessThanOrEqual(footerLineY)
        }

        // Non-footer texts stay above footerLineY
        const bodyTexts = texts.filter((t) => t.text !== data.footer)
        for (const t of bodyTexts) {
          expect(t.y).toBeLessThan(footerLineY)
        }

        // Rank pills only when showRanks is true
        expect(texts.some((t) => t.text === "#1")).toBe(showMeta)

        // Overflow note appears when 12 items are clipped to 3x3 (9 items)
        if (grid === "3x3") {
          expect(texts.some((t) => t.text === "+3 more in collection")).toBe(true)
        }
      })
    }
  }

  test("shows overflow note when collection has more than 25 items", () => {
    const data = buildCollectionPosterData(makeCollection(28), "alice")
    const { canvas, texts } = createMockCanvas()

    renderCollectionPosterCanvas(canvas, data, new Map(), {
      theme: "light",
      grid: "5x5",
      showTitles: true,
      showRatings: true,
      showRanks: true,
    })

    const footerLineY = canvas.height - 52 - 68
    const overflowText = texts.find((t) => t.text === "+3 more in collection")
    expect(overflowText).toBeTruthy()
    expect(overflowText!.y).toBeLessThan(footerLineY)
  })
})
