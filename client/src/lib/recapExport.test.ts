import { describe, expect, test, vi } from "vitest"
import { buildRecapData, formatAvgPace, formatPeriodLabel, renderRecapCanvas } from "./recapExport"
import type { StatLog } from "./stats"

let seq = 1
function makeLog(overrides: Partial<{
  type: string
  title: string
  status: string | null
  rating: number | null
  creator: string | null
  logged_at: string
  details: Record<string, unknown> | null
  tags: { id: string; name: string }[]
  genres: string[] | null
  imageUrl: string | null
  subtype: string | null
}>): StatLog {
  const id = String(seq++)
  return {
    id,
    status: overrides.status === undefined ? "completed" : overrides.status,
    rating: overrides.rating === undefined ? null : overrides.rating,
    logged_at: overrides.logged_at ?? "2026-10-15T12:00:00.000Z",
    tags: overrides.tags,
    media: {
      id: `m-${id}`,
      title: overrides.title ?? `Item ${id}`,
      creator: overrides.creator ?? null,
      imageUrl: overrides.imageUrl ?? null,
      details: overrides.details ?? null,
      genres: overrides.genres ?? null,
      subtype: overrides.subtype ?? null,
      mediaType: { name: overrides.type ?? "book" },
    },
  }
}

describe("buildRecapData", () => {
  test("formats period labels and average pace cleanly", () => {
    expect(formatPeriodLabel({ mode: "year", year: 2026 })).toBe("2026 in Review")
    expect(formatPeriodLabel({ mode: "month", year: 2026, month: 10 })).toBe("October 2026")
    expect(formatPeriodLabel({ mode: "all" })).toBe("All-Time Review")

    const paceLogs = [
      makeLog({ logged_at: "2026-08-01T12:00:00Z" }),
      makeLog({ logged_at: "2026-09-01T12:00:00Z" }),
      makeLog({ logged_at: "2026-10-01T12:00:00Z" }),
    ]
    expect(formatAvgPace(paceLogs, { mode: "year", year: 2026 })).toBe("1 items / mo")
    expect(formatAvgPace(paceLogs, { mode: "month", year: 2026, month: 10 })).toBeNull()
    expect(formatAvgPace([makeLog({ logged_at: "2026-10-01T12:00:00Z" })], { mode: "year", year: 2026 })).toBeNull()
  })

  test("all-media summary aggregates hours, pages, games, busiest month, 1 cover per type, and no Rating Style", () => {
    const logs: StatLog[] = [
      makeLog({ type: "movie", title: "Dune", rating: 90, creator: "Villeneuve", logged_at: "2026-10-10T12:00:00Z", details: { runtime: 155 } }),
      makeLog({ type: "movie", title: "Arrival", rating: 95, creator: "Villeneuve", logged_at: "2026-10-12T12:00:00Z", details: { runtime: 116 } }),
      makeLog({ type: "tv", subtype: "season", title: "Severance S1", rating: 92, creator: "Ben Stiller", logged_at: "2026-10-18T12:00:00Z", details: { episodeCount: 9, durationSec: 3000 } }),
      makeLog({ type: "book", title: "Piranesi", rating: 88, creator: "Susanna Clarke", logged_at: "2026-09-05T12:00:00Z", details: { pageCount: 272 } }),
      makeLog({ type: "game", title: "Hades", rating: 85, creator: "Supergiant", logged_at: "2026-08-01T12:00:00Z", details: { avgPlaytimeHours: 22 } }),
    ]

    const data = buildRecapData(logs, { mode: "year", year: 2026 }, "all", "alice")

    expect(data.scope).toBe("all")
    expect(data.footer).toBe("@alice · 2026 in Review")
    expect(data.stamp.main).toBe("5 ITEMS")
    expect(data.stamp.bottom).toBe("AVG 90 / 100")

    // Movies (271m) + TV (450m) = 721m -> 12h
    expect(data.ledger.find((i) => i.label === "WATCHED")?.value).toBe("12h")
    expect(data.ledger.find((i) => i.label === "PAGES READ")?.value).toBe("272")
    expect(data.ledger.find((i) => i.label === "GAMES")?.value).toBe("1")
    expect(data.ledger.find((i) => i.label === "GAMES")?.sub).toBe("1 finished")
    expect(data.ledger.find((i) => i.label === "BUSIEST MONTH")?.value).toBe("Oct")

    // One top pick per media type present (4 types)
    expect(data.covers).toHaveLength(4)
    expect(data.covers.find((c) => c.typeLabel === "Movie")?.title).toBe("Arrival")

    // Breakdown adds up to ~100% and never uses "Other"
    const totalPct = data.breakdown.reduce((sum, s) => sum + s.pct, 0)
    expect(Math.round(totalPct)).toBe(100)
    expect(data.breakdown.some((s) => s.label === "Other")).toBe(false)

    // No Rating Style, no arbitrary cross-type Top Creator, no duplicate Busiest Month
    expect(data.facts.some((f) => /rating style/i.test(f.label))).toBe(false)
    expect(data.facts.some((f) => /creator|author|director/i.test(f.label))).toBe(false)
    expect(data.facts.some((f) => f.label === "Busiest Month")).toBe(false)
    expect(data.facts.find((f) => f.label === "Avg Pace")?.value).toBe("1.7 items / mo")
    expect(data.facts.find((f) => f.label === "Completion")?.value).toBe("100% finished")
    expect(data.facts.find((f) => f.label === "Rated")?.value).toBe("5 of 5")
    expect(data.histogram).toHaveLength(10)
  })

  test("breakdown lists all 7 media types by name without collapsing into Other", () => {
    const types = ["movie", "tv", "book", "anime", "manga", "game", "music"]
    const logs = types.map((type, i) => makeLog({ type, title: `${type} ${i}` }))
    const data = buildRecapData(logs, { mode: "year", year: 2026 }, "all", "alice")

    expect(data.breakdown).toHaveLength(7)
    expect(data.breakdown.some((s) => s.label === "Other")).toBe(false)
  })

  test("per-type book recap returns type-specific ledger, top 5 covers, top 3 Authors, Top Category, and Top Tags", () => {
    const books: StatLog[] = Array.from({ length: 6 }, (_, i) =>
      makeLog({
        type: "book",
        title: `Book ${i + 1}`,
        rating: 60 + i * 7,
        creator: i < 2 ? "Ursula K. Le Guin" : `Author ${i}`,
        logged_at: `2026-10-0${i + 1}T12:00:00Z`,
        details: { pageCount: 200 + i * 50 },
        tags: i < 3 ? [{ id: "t1", name: "favorites" }] : [{ id: "t2", name: "classic" }],
        genres: ["Sci-Fi"],
      }),
    )

    const data = buildRecapData(books, { mode: "year", year: 2026 }, "book", null)

    expect(data.scope).toBe("book")
    expect(data.footer).toBe("2026 in Review")
    expect(data.stamp.top).toBe("BOOK")
    expect(data.stamp.main).toBe("6 LOGGED")
    expect(data.covers).toHaveLength(5)
    expect(data.covers[0].title).toBe("Book 6")
    expect(data.ledger.find((i) => i.label === "PAGES READ")?.value).toBe("1,950")
    expect(data.facts.find((f) => f.label === "Top Authors")?.value).toContain("Ursula K. Le Guin (2)")
    expect(data.facts.find((f) => f.label === "Top Authors")?.value).toContain(" · ")
    expect(data.facts.find((f) => f.label === "Top Category")?.value).toBe("Sci-Fi")
    expect(data.facts.find((f) => f.label === "Top Tags")?.value).toBe("#classic · #favorites")
    expect(data.facts.length).toBeLessThanOrEqual(4)
    expect(data.facts.some((f) => /rating style/i.test(f.label))).toBe(false)
  })

  test("musicSubtype filters music logs and updates kicker for all, album, and track", () => {
    const musicLogs: StatLog[] = [
      makeLog({ type: "music", subtype: "album", title: "Album A", rating: 90 }),
      makeLog({ type: "music", subtype: null, title: "Legacy Album", rating: 85 }),
      makeLog({ type: "music", subtype: "track", title: "Track 1", rating: 95 }),
    ]

    const allMusic = buildRecapData(musicLogs, { mode: "year", year: 2026 }, "music", "alice", "all")
    expect(allMusic.kicker).toBe("READING ROOM SLIP · MUSIC")
    expect(allMusic.totalCount).toBe(3)

    const albumsOnly = buildRecapData(musicLogs, { mode: "year", year: 2026 }, "music", "alice", "album")
    expect(albumsOnly.kicker).toBe("READING ROOM SLIP · MUSIC · ALBUMS")
    expect(albumsOnly.totalCount).toBe(2)
    expect(albumsOnly.covers.map((c) => c.title)).toEqual(["Album A", "Legacy Album"])

    const tracksOnly = buildRecapData(musicLogs, { mode: "year", year: 2026 }, "music", "alice", "track")
    expect(tracksOnly.kicker).toBe("READING ROOM SLIP · MUSIC · TRACKS")
    expect(tracksOnly.totalCount).toBe(1)
    expect(tracksOnly.covers.map((c) => c.title)).toEqual(["Track 1"])
  })

  test("handles empty and unrated logs cleanly without NaN", () => {
    const empty = buildRecapData([], { mode: "all" }, "all", "")
    expect(empty.stamp.main).toBe("0 ITEMS")
    expect(empty.covers).toHaveLength(0)
    expect(empty.breakdown).toHaveLength(0)
    expect(empty.stamp.bottom).not.toContain("NaN")

    const unrated = [makeLog({ type: "movie", title: "Mystery", rating: null, creator: "Solo Director", genres: ["Drama"] })]
    const movieData = buildRecapData(unrated, { mode: "year", year: 2026 }, "movie", "bob")
    expect(movieData.stamp.bottom).toBe("100% DONE")
    expect(movieData.facts.find((f) => f.label === "Top Director")?.value).toBe("Solo Director")
    expect(movieData.facts.find((f) => f.label === "Top Category")?.value).toBe("Drama")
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

describe("renderRecapCanvas layout boundaries", () => {
  const coverCounts = [0, 1, 4, 5]
  const aspects = ["square", "story"] as const
  const scopes = ["all", "book"] as const

  for (const aspect of aspects) {
    for (const scope of scopes) {
      for (const count of coverCounts) {
        for (const showTitles of [true, false]) {
          for (const showRatings of [true, false]) {
            test(`${aspect} / ${scope} with ${count} covers (titles=${showTitles}, ratings=${showRatings}) stays above footerLineY`, () => {
              const types = ["movie", "tv", "book", "anime", "game"]
              const logs: StatLog[] = Array.from({ length: count }, (_, i) =>
                makeLog({
                  type: scope === "all" ? types[i % types.length] : "book",
                  subtype: scope === "all" && types[i % types.length] === "tv" ? "season" : null,
                  title: `Title ${i + 1}`,
                  rating: 80 + i * 2,
                  creator: `Creator ${i + 1}`,
                  logged_at: `2026-10-${String(i + 1).padStart(2, "0")}T12:00:00Z`,
                  details: { pageCount: 250, runtime: 120, episodeCount: 10, durationSec: 2700 },
                  tags: [{ id: "t1", name: "favs" }],
                  genres: ["Drama"],
                }),
              )

              const data = buildRecapData(logs, { mode: "year", year: 2026 }, scope, "alice")
              const { canvas, rects, texts } = createMockCanvas()

              renderRecapCanvas(canvas, data, new Map(), {
                theme: "light",
                aspect,
                showTitles,
                showRatings,
              })

              const H = aspect === "story" ? 1920 : 1080
              const outerPad = aspect === "story" ? 60 : 52
              const cardBottom = H - outerPad
              const footerLineY = cardBottom - (aspect === "story" ? 92 : 68)

              expect(canvas.width).toBe(1080)
              expect(canvas.height).toBe(H)

              // Footer divider must exist cleanly inside card
              expect(rects.some((r) => Math.abs(r.y - footerLineY) < 0.01 && r.h <= 2)).toBe(true)

              // Non-footer body rectangles (excluding background/glow/card top stripe/footer dude)
              const bodyRects = rects.filter((r) => {
                if (r.y === 0 && r.h === H) return false // background / glow
                if (r.y >= footerLineY) return false // footer divider & blue dude
                return true
              })
              for (const r of bodyRects) {
                expect(r.y + r.h).toBeLessThanOrEqual(footerLineY)
              }

              // Non-footer text must stay above footerLineY
              const bodyTexts = texts.filter((t) => t.text !== data.footer)
              for (const t of bodyTexts) {
                expect(t.y).toBeLessThan(footerLineY)
              }

              // Rating distribution heading should render when there's room
              if (aspect === "story") {
                expect(texts.some((t) => t.text === "RATING DISTRIBUTION")).toBe(true)
              }

              // When ratings are hidden, no numeric rating pill text should be drawn for covers
              if (count > 0 && !showRatings) {
                expect(texts.some((t) => t.text === "80")).toBe(false)
              }
              if (count > 0 && showRatings) {
                expect(texts.some((t) => t.text === "80")).toBe(true)
              }
            })
          }
        }
      }
    }
  }

  for (const aspect of aspects) {
    for (const showTitles of [true, false]) {
      test(`${aspect} / all with 7 media types (titles=${showTitles}) wraps legend cleanly above footerLineY`, () => {
        const types = ["movie", "tv", "book", "anime", "manga", "game", "music"]
        const logs: StatLog[] = types.map((type, i) =>
          makeLog({
            type,
            subtype: type === "tv" ? "season" : null,
            title: `Title ${i + 1}`,
            rating: 75 + i * 3,
            logged_at: `2026-${String((i % 3) + 8).padStart(2, "0")}-10T12:00:00Z`,
            details: { pageCount: 250, runtime: 120, episodeCount: 10, durationSec: 2700 },
          }),
        )

        const data = buildRecapData(logs, { mode: "year", year: 2026 }, "all", "alice")
        const { canvas, rects, texts } = createMockCanvas()
        renderRecapCanvas(canvas, data, new Map(), {
          theme: "light",
          aspect,
          showTitles,
          showRatings: true,
        })

        const H = aspect === "story" ? 1920 : 1080
        const outerPad = aspect === "story" ? 60 : 52
        const footerLineY = H - outerPad - (aspect === "story" ? 92 : 68)

        const bodyRects = rects.filter((r) => !(r.y === 0 && r.h === H) && r.y < footerLineY)
        for (const r of bodyRects) {
          expect(r.y + r.h).toBeLessThanOrEqual(footerLineY)
        }
        const bodyTexts = texts.filter((t) => t.text !== data.footer)
        for (const t of bodyTexts) {
          expect(t.y).toBeLessThan(footerLineY)
        }
      })
    }
  }
})
