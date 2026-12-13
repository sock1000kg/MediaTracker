// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { renderWithProviders } from "@/test/render"
import StatsSection from "@/pages/sections/StatsSection"
import LogsSection from "@/pages/sections/LogSection"
import { StatsPile } from "./StatsPile"
import { WaxSeal } from "@/components/letters/WaxSeal"
import * as logsApi from "@/api/logs"
import type { Log } from "@/types/mainTypes"

vi.mock("@/api/logs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api/logs")>()
  return {
    ...actual,
    fetchLogs: vi.fn(),
  }
})

const apiFetch = vi.fn()
vi.mock("@/api/clientWrapper", () => ({
  apiFetch: (...args: unknown[]) => apiFetch(...args),
}))

const NOW = new Date(2026, 10, 20, 12)

const makeLog = (id: string, title: string, type: string, logged: Date, over: Partial<Log> = {}): Log => ({
  id,
  status: "completed",
  rating: null,
  notes: "",
  logged_at: logged.toISOString(),
  entries: [{ id: `e-${id}`, logId: id, finishedAt: logged.toISOString() } as Log["entries"][0]],
  entryCount: 1,
  tags: [],
  collectionIds: [],
  media: {
    id: `m-${id}`,
    title,
    mediaType: { name: type },
    details: {},
  } as Log["media"],
  ...over,
})

describe("Stats pile", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(NOW)
    localStorage.clear()
    apiFetch.mockReset()
    apiFetch.mockImplementation(async (url: string) => {
      if (url === "/preferences") return {}
      if (url === "/letters/summary") return { sealed: 0, ready: 0, nextOpensAt: null }
      return []
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("on the Stats page: six tiles in order, Logged counts the selection, and the pile has no text", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    // Logs in two different months (October 2026 and November 2026) and 2025, different types
    const logs: Log[] = [
      makeLog("1", "Dune", "book", new Date(2026, 10, 5, 12)),
      makeLog("2", "Neuromancer", "book", new Date(2026, 10, 10, 12)),
      makeLog("3", "Blade Runner", "movie", new Date(2026, 10, 12, 12)),
      makeLog("4", "Old Book", "book", new Date(2026, 9, 15, 12)),
      makeLog("5", "Past Book", "book", new Date(2025, 5, 1, 12)),
    ]
    vi.mocked(logsApi.fetchLogs).mockResolvedValue(logs)

    const { container } = renderWithProviders(<StatsSection />)

    // By default for 2026 logs, initialRange picks year 2026 (excluding the 2025 log)
    const pile = await screen.findByRole("region", { name: "Your pile" })
    expect(pile.textContent?.trim()).toBe("")

    const tiles = container.querySelector("dl")!
    const labels = Array.from(tiles.querySelectorAll("dt")).map((dt) => dt.textContent)
    expect(labels).toEqual(["Logged", "Completed", "In progress", "Wishlist", "Average rating", "Completion rate"])
    expect(screen.queryByText("Finished")).not.toBeInTheDocument()

    const valueOf = (label: string) => {
      const dt = Array.from(tiles.querySelectorAll("dt")).find((el) => el.textContent === label)
      return dt?.parentElement?.querySelector("dd")?.textContent
    }
    expect(valueOf("Logged")).toBe("4")

    // Switching type tab to "Book" narrows the selection to 3 logs (excluding the 2025 book)
    const bookTab = await screen.findByRole("tab", { name: "Book" })
    await user.click(bookTab)

    expect(valueOf("Logged")).toBe("3")
  })

  it("with an empty period shows only the nothing-logged message and no pile", async () => {
    localStorage.setItem("stats.range", "last12")
    vi.mocked(logsApi.fetchLogs).mockResolvedValue([makeLog("1", "Old Book", "book", new Date(2024, 5, 1, 12))])

    renderWithProviders(<StatsSection />)

    expect(await screen.findByText("Nothing logged in this range. Pick another one above.")).toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "Your pile" })).not.toBeInTheDocument()
    expect(screen.queryByText("Logged")).not.toBeInTheDocument()
  })

  it("no pile section appears on the Logs page any more", async () => {
    const logs: Log[] = [makeLog("1", "Dune", "book", new Date(2026, 10, 5, 12))]
    vi.mocked(logsApi.fetchLogs).mockResolvedValue(logs)
    apiFetch.mockImplementation(async (url: string) => {
      if (url === "/logs") return logs
      if (url === "/letters/summary") return { sealed: 0, ready: 0, nextOpensAt: null }
      if (url === "/preferences") return {}
      return []
    })

    renderWithProviders(<LogsSection />)

    await waitFor(() => {
      expect(screen.getByText("Dune")).toBeInTheDocument()
    })

    expect(screen.queryByRole("region", { name: "Your pile" })).not.toBeInTheDocument()
    expect(screen.queryByRole("region", { name: "This month's pile" })).not.toBeInTheDocument()
  })

  it("colours each object by its rating: red low, amber mid, yellow high, neutral unrated", async () => {
    const day = new Date(2026, 10, 5, 12)
    const logs = [
      makeLog("1", "Low", "book", day, { rating: 30 }),
      makeLog("2", "Mid", "book", day, { rating: 65 }),
      makeLog("3", "High", "book", day, { rating: 90 }),
      makeLog("4", "None", "book", day),
    ]
    const { container } = renderWithProviders(<StatsPile logs={logs} />)
    await waitFor(() => expect(container.querySelectorAll("[data-pile-body]")).toHaveLength(4))
    const fillOf = (id: string) =>
      container.querySelector(`[data-pile-body="${id}"] rect`)?.getAttribute("fill")
    expect(fillOf("1")).toBe("var(--pile-low)")
    expect(fillOf("2")).toBe("var(--pile-mid)")
    expect(fillOf("3")).toBe("var(--pile-high)")
    expect(fillOf("4")).toBe("var(--pile-unrated)")
  })

  it("keeps anime discs grey with the rating colour on their edge strip", async () => {
    const logs = [makeLog("1", "Akira", "anime", new Date(2026, 10, 5, 12), { rating: 90 })]
    const { container } = renderWithProviders(<StatsPile logs={logs} />)
    await waitFor(() => expect(container.querySelector("[data-pile-body]")).toBeInTheDocument())
    const fills = [...container.querySelectorAll("[data-pile-body] rect")].map((r) => r.getAttribute("fill"))
    expect(fills).toEqual(["#c9c6c0", "var(--pile-high)"])
  })

  it("with reduced motion, shows one positioned object per drawn log once matter-js loads", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    }) as unknown as MediaQueryList)

    const logs = [
      makeLog("1", "Dune", "book", new Date(2026, 10, 5, 12)),
      makeLog("2", "Akira", "anime", new Date(2026, 10, 6, 12)),
    ]
    const { container } = renderWithProviders(<StatsPile logs={logs} />)

    await waitFor(() => {
      const groups = container.querySelectorAll("[data-pile-body]")
      expect(groups).toHaveLength(2)
      for (const group of groups) {
        expect(group.getAttribute("transform")).toMatch(/^translate\(/)
        expect(group.getAttribute("visibility")).toBe("visible")
      }
    })
  })

  it("with motion allowed, runs frames until the pile is done and then stops", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    }) as unknown as MediaQueryList)

    let nextId = 1
    const pending = new Map<number, FrameRequestCallback>()
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      const id = nextId
      nextId += 1
      pending.set(id, cb)
      return id
    })
    vi.stubGlobal("cancelAnimationFrame", (id: number) => { pending.delete(id) })

    const logs = [
      makeLog("1", "Dune", "book", new Date(2026, 10, 5, 12)),
      makeLog("2", "Akira", "anime", new Date(2026, 10, 6, 12)),
    ]
    const { container } = renderWithProviders(<StatsPile logs={logs} />)

    await waitFor(() => expect(pending.size).toBeGreaterThan(0))

    let frames = 0
    while (pending.size > 0 && frames < 2000) {
      const [id, cb] = pending.entries().next().value as [number, FrameRequestCallback]
      pending.delete(id)
      cb(0)
      frames += 1
    }

    // The loop stopped on its own, well before the step cap
    expect(frames).toBeGreaterThan(0)
    expect(frames).toBeLessThan(1500)
    expect(pending.size).toBe(0)
    for (const group of container.querySelectorAll("[data-pile-body]")) {
      expect(group.getAttribute("transform")).toMatch(/^translate\(/)
      expect(group.getAttribute("visibility")).toBe("visible")
    }
  })

  it("hides the whole old pile when the selection changes, then shows each object as it enters", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(() => false),
    }) as unknown as MediaQueryList)

    let nextId = 1
    const pending = new Map<number, FrameRequestCallback>()
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      const id = nextId
      nextId += 1
      pending.set(id, cb)
      return id
    })
    vi.stubGlobal("cancelAnimationFrame", (id: number) => { pending.delete(id) })

    const runFrames = () => {
      let frames = 0
      while (pending.size > 0 && frames < 2000) {
        const [id, cb] = pending.entries().next().value as [number, FrameRequestCallback]
        pending.delete(id)
        cb(0)
        frames += 1
      }
      return frames
    }

    const shared = makeLog("1", "Dune", "book", new Date(2026, 10, 5, 12))
    const dropped = makeLog("2", "Akira", "anime", new Date(2026, 10, 6, 12))
    const { container, rerender } = renderWithProviders(
      <StatsPile logs={[shared, dropped]} />,
    )

    await waitFor(() => expect(pending.size).toBeGreaterThan(0))
    runFrames()
    expect(pending.size).toBe(0)
    for (const group of container.querySelectorAll("[data-pile-body]")) {
      expect(group.getAttribute("visibility")).toBe("visible")
    }

    // The new selection shares log 1 and adds log 3, so the shared node survives.
    const added = makeLog("3", "Neuromancer", "book", new Date(2026, 10, 7, 12))
    rerender(<StatsPile logs={[shared, added]} />)

    // Before running any new frame, nothing from the old pile may still show.
    expect(pending.size).toBeGreaterThan(0)
    for (const group of container.querySelectorAll("[data-pile-body]")) {
      expect(group.getAttribute("visibility")).not.toBe("visible")
    }

    runFrames()
    for (const group of container.querySelectorAll("[data-pile-body]")) {
      expect(group.getAttribute("visibility")).toBe("visible")
    }

    // A new period with the same drawn logs (e.g. All time vs 2026 past 150 logs) still drops again.
    rerender(<StatsPile logs={[shared, added]} dropKey="y:2026|all" />)
    expect(pending.size).toBeGreaterThan(0)
    for (const group of container.querySelectorAll("[data-pile-body]")) {
      expect(group.getAttribute("visibility")).not.toBe("visible")
    }
    runFrames()
    for (const group of container.querySelectorAll("[data-pile-body]")) {
      expect(group.getAttribute("visibility")).toBe("visible")
    }
  })
})

describe("WaxSeal tones", () => {
  it("renders correct fills and strokes for sealed, ready, and opened", () => {
    const { container: cSealed } = renderWithProviders(<WaxSeal tone="sealed" />)
    const pSealed = cSealed.querySelector("path")!
    const cirSealed = cSealed.querySelector("circle")!
    expect(pSealed.getAttribute("fill")).toBe("var(--wax)")
    expect(pSealed.getAttribute("stroke")).toBeNull()
    expect(cirSealed.getAttribute("stroke")).toBe("#fff8f0")
    expect(cirSealed.getAttribute("stroke-opacity")).toBe("0.45")

    const { container: cReady } = renderWithProviders(<WaxSeal tone="ready" />)
    const pReady = cReady.querySelector("path")!
    const cirReady = cReady.querySelector("circle")!
    expect(pReady.getAttribute("fill")).toBe("var(--gold)")
    expect(cirReady.getAttribute("stroke")).toBe("#fff8f0")
    expect(cirReady.getAttribute("stroke-opacity")).toBe("0.45")

    const { container: cOpened } = renderWithProviders(<WaxSeal tone="opened" />)
    const pOpened = cOpened.querySelector("path")!
    const cirOpened = cOpened.querySelector("circle")!
    expect(pOpened.getAttribute("fill")).toBe("none")
    expect(pOpened.getAttribute("stroke")).toBe("var(--muted-foreground)")
    expect(cirOpened.getAttribute("stroke")).toBe("var(--muted-foreground)")
  })
})
