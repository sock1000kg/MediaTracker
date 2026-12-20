// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from "vitest"
import { waitFor } from "@testing-library/react"
import { renderWithProviders } from "@/test/render"
import { StatsPile } from "./StatsPile"
import { PILE_HEIGHT, PILE_WIDTH } from "@/lib/statsPile"
import type { Log } from "@/types/mainTypes"

// The settled pile is faked: one object resting with its top well above the drawing
vi.mock("@/lib/statsPile", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/statsPile")>()
  return {
    ...real,
    settlePile: (_m: unknown, bodies: { id: string }[]) => bodies.map((b, i) => ({ id: b.id, x: 240, y: i === 0 ? -40 : 150, angle: 0 })),
  }
})

const log = (id: string): Log => ({
  id, logged_at: new Date(2026, 10, 5).toISOString(), entries: [], rating: 60,
  media: { id: `m${id}`, title: id, mediaType: { name: "book" }, details: {} },
}) as unknown as Log

describe("StatsPile zoom to fit", () => {
  afterEach(() => vi.restoreAllMocks())

  it("with reduced motion, widens the view so the highest object shows, ground still along the bottom", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion"), media: query, onchange: null,
      addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(() => false),
    }) as unknown as MediaQueryList)

    const { container } = renderWithProviders(<StatsPile logs={[log("a"), log("b")]} />)
    const svg = container.querySelector("svg")!
    await waitFor(() => expect(svg.getAttribute("viewBox")).not.toBe(`0 0 ${PILE_WIDTH} ${PILE_HEIGHT}`))

    const [x, y, w, h] = svg.getAttribute("viewBox")!.split(" ").map(Number)
    expect(y).toBeLessThan(-40)
    expect(y + h).toBeCloseTo(PILE_HEIGHT)
    expect(x + w / 2).toBeCloseTo(PILE_WIDTH / 2)
    const ground = container.querySelector("rect[fill='var(--ground)']")!
    expect(Number(ground.getAttribute("x"))).toBeCloseTo(x)
    expect(Number(ground.getAttribute("width"))).toBeCloseTo(w)
  })
})
