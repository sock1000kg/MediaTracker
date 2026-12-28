import { describe, expect, test, vi } from "vitest"
import { drawCoverTile, EXPORT_PALETTES } from "./exportCanvas"
import { recapCoverRatio, renderRecapCanvas } from "./recapCanvas"
import { buildRecapData } from "./recapData"
import type { StatLog } from "./stats"

function createMockCtx() {
  const noop = vi.fn()
  const fillRect = vi.fn()
  const drawImage = vi.fn()
  const ctx = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    font: "",
    textAlign: "left",
    textBaseline: "top",
    globalAlpha: 1,
    save: noop,
    restore: noop,
    beginPath: noop,
    closePath: noop,
    moveTo: noop,
    lineTo: noop,
    quadraticCurveTo: noop,
    clip: noop,
    stroke: noop,
    fill: noop,
    fillRect,
    drawImage,
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
  }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, fillRect, drawImage }
}

describe("recapCoverRatio", () => {
  test("returns square, landscape, and portrait ratios by scope", () => {
    expect(recapCoverRatio("music")).toBe(1)
    expect(recapCoverRatio("Music")).toBe(1)
    expect(recapCoverRatio("boardgame")).toBe(1)
    expect(recapCoverRatio("game")).toBe(0.65)
    expect(recapCoverRatio("book")).toBe(1.4)
    expect(recapCoverRatio("movie")).toBe(1.4)
    expect(recapCoverRatio("tv")).toBe(1.4)
    expect(recapCoverRatio("anime")).toBe(1.4)
    expect(recapCoverRatio("manga")).toBe(1.4)
    expect(recapCoverRatio("all")).toBe(1.4)
    expect(recapCoverRatio("custom")).toBe(1.4)
  })
})

describe("drawCoverTile fit modes", () => {
  const palette = EXPORT_PALETTES.light

  test("contain letterboxes a wide image inside a portrait tile without cropping", () => {
    const { ctx, fillRect, drawImage } = createMockCtx()
    const img = { naturalWidth: 200, naturalHeight: 100 } as HTMLImageElement

    drawCoverTile(
      ctx,
      { x: 10, y: 20, w: 100, h: 140 },
      img,
      { title: "Wide", fit: "contain" },
      palette,
    )

    expect(fillRect).toHaveBeenCalledWith(10, 20, 100, 140)
    expect(drawImage).toHaveBeenCalledTimes(1)
    // scale = min(100/200, 140/100) = 0.5 -> dw=100, dh=50, dx=10, dy=20+(140-50)/2=65
    expect(drawImage).toHaveBeenCalledWith(img, 10, 65, 100, 50)
  })

  test("contain pillarboxes a tall image inside a square tile without cropping", () => {
    const { ctx, fillRect, drawImage } = createMockCtx()
    const img = { naturalWidth: 100, naturalHeight: 200 } as HTMLImageElement

    drawCoverTile(
      ctx,
      { x: 0, y: 0, w: 100, h: 100 },
      img,
      { title: "Tall", fit: "contain" },
      palette,
    )

    expect(fillRect).toHaveBeenCalledWith(0, 0, 100, 100)
    expect(drawImage).toHaveBeenCalledTimes(1)
    // scale = min(100/100, 100/200) = 0.5 -> dw=50, dh=100, dx=25, dy=0
    expect(drawImage).toHaveBeenCalledWith(img, 25, 0, 50, 100)
  })

  test("cover (default) center-crops using 9-arg drawImage", () => {
    const { ctx, fillRect, drawImage } = createMockCtx()
    const img = { naturalWidth: 200, naturalHeight: 100 } as HTMLImageElement

    drawCoverTile(ctx, { x: 0, y: 0, w: 100, h: 100 }, img, { title: "Wide" }, palette)

    expect(fillRect).toHaveBeenCalledWith(0, 0, 100, 100)
    expect(drawImage).toHaveBeenCalledTimes(1)
    // boxRatio=1, imgRatio=2 -> sw=100, sx=50, sy=0, sh=100
    expect(drawImage).toHaveBeenCalledWith(img, 50, 0, 100, 100, 0, 0, 100, 100)
  })
})

describe("renderRecapCanvas square game strip sizing", () => {
  test.each([1, 2, 3])("keeps %i game cover(s) at the 0.65 slot ratio without stretching", (count) => {
    const noop = vi.fn()
    const drawImage = vi.fn()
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
      fillRect: noop,
      strokeRect: noop,
      fillText: noop,
      setLineDash: noop,
      drawImage,
      createRadialGradient: vi.fn(() => gradient),
      measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
    }
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => ctx),
    } as unknown as HTMLCanvasElement

    const logs: StatLog[] = Array.from({ length: count }, (_, i) => ({
      id: `l-${i}`,
      status: "completed",
      rating: 90 - i,
      logged_at: `2026-10-0${i + 1}T12:00:00Z`,
      media: {
        id: `g-${i}`,
        title: `Game ${i + 1}`,
        imageUrl: `https://example.com/g${i}.jpg`,
        mediaType: { name: "game" },
      },
    }))

    const data = buildRecapData(logs, { mode: "year", year: 2026 }, "game", "alice")
    const img = { naturalWidth: 460, naturalHeight: 215 } as HTMLImageElement
    const coversMap = new Map(data.covers.map((c) => [c.id, img]))

    renderRecapCanvas(canvas, data, coversMap, {
      theme: "light",
      aspect: "square",
      coverFit: "contain",
      showTitles: false,
      showRatings: false,
    })

    // iw = 1080 - 52*2 - 52*2 = 872, maxItems = 3, gap = 18 -> slotW = (872 - 36) / 3 ≈ 278.67, tileH = 181
    expect(drawImage).toHaveBeenCalledTimes(count)
    for (const call of drawImage.mock.calls) {
      const [, , , dw, dh] = call as [HTMLImageElement, number, number, number, number]
      expect(dw).toBeCloseTo((872 - 18 * 2) / 3, 1)
      expect(dh).toBeLessThanOrEqual(181)
      expect(dw / dh).toBeCloseTo(460 / 215, 2)
    }
  })
})
