import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  buildLibraryScripts,
  buildTabScripts,
  dudeReducer,
  dudeSay,
  initialDudeState,
  DUDE_SAY_EVENT,
  type DudeScript,
  type DudeState,
} from "./dude"

describe("dude logic & events", () => {
  beforeEach(() => {
    const target = new EventTarget()
    // @ts-expect-error mock window for node vitest environment
    globalThis.window = target
    // @ts-expect-error mock CustomEvent for node
    globalThis.CustomEvent = class CustomEvent<T> extends Event {
      detail: T
      constructor(type: string, options?: { detail?: T }) {
        super(type)
        this.detail = options?.detail as T
      }
    }
  })
  describe("dudeSay bus", () => {
    it("dispatches DUDE_SAY_EVENT with text and ms on window", () => {
      const listener = vi.fn()
      window.addEventListener(DUDE_SAY_EVENT, listener)

      dudeSay("Looking good!", 4000)

      expect(listener).toHaveBeenCalledTimes(1)
      const event = listener.mock.calls[0][0] as CustomEvent<{ text: string; ms?: number }>
      expect(event.detail).toEqual({ text: "Looking good!", ms: 4000 })

      window.removeEventListener(DUDE_SAY_EVENT, listener)
    })

    it("defaults ms to undefined when not supplied", () => {
      const listener = vi.fn()
      window.addEventListener(DUDE_SAY_EVENT, listener)

      dudeSay("Quick quip")

      expect(listener).toHaveBeenCalledTimes(1)
      const event = listener.mock.calls[0][0] as CustomEvent<{ text: string; ms?: number }>
      expect(event.detail).toEqual({ text: "Quick quip", ms: undefined })

      window.removeEventListener(DUDE_SAY_EVENT, listener)
    })
  })

  describe("dudeReducer - say action", () => {
    it("sets bubble with text and ms", () => {
      const state: DudeState = { ...initialDudeState }
      const next = dudeReducer(state, { type: "say", text: "Stats line here", ms: 5000 })

      expect(next.bubble).toEqual({
        id: 1,
        text: "Stats line here",
        ms: 5000,
      })
      expect(next.bubbleCount).toBe(1)
    })

    it("increments bubble id on subsequent say actions", () => {
      let state = dudeReducer(initialDudeState, { type: "say", text: "First", ms: 3000 })
      expect(state.bubble?.id).toBe(1)

      state = dudeReducer(state, { type: "say", text: "Second", ms: 3000 })
      expect(state.bubble?.id).toBe(2)
      expect(state.bubble?.text).toBe("Second")
    })

    it("clears bubble on hide action", () => {
      let state = dudeReducer(initialDudeState, { type: "say", text: "First", ms: 3000 })
      expect(state.bubble).not.toBeNull()

      state = dudeReducer(state, { type: "hide" })
      expect(state.bubble).toBeNull()
    })
  })

  describe("dude sleeping state", () => {
    it("ignores poke actions while asleep", () => {
      const asleepState: DudeState = { ...initialDudeState, asleep: true }
      const next = dudeReducer(asleepState, { type: "poke" })
      expect(next).toBe(asleepState)
    })

    it("wakes up on wake action", () => {
      const asleepState: DudeState = { ...initialDudeState, asleep: true, clicks: 12 }
      const next = dudeReducer(asleepState, { type: "wake" })
      expect(next.asleep).toBe(false)
      expect(next.clicks).toBe(0)
    })
  })

  describe("multi-line scripts", () => {
    it("plays out a multi-line script sequentially across consecutive pokes before picking a new script", () => {
      const pool: DudeScript[] = [
        ["line 1", "line 2", "line 3"],
        ["other 1", "other 2"],
      ]

      let state = dudeReducer(initialDudeState, { type: "poke", pool, rand: 0 })
      expect(state.bubble?.text).toBe("line 1")

      state = dudeReducer(state, { type: "poke", pool, rand: 0.9 })
      expect(state.bubble?.text).toBe("line 2")

      state = dudeReducer(state, { type: "poke", pool, rand: 0.9 })
      expect(state.bubble?.text).toBe("line 3")

      // Next poke picks a new script (and avoids repeating the just-finished one)
      state = dudeReducer(state, { type: "poke", pool, rand: 0 })
      expect(state.bubble?.text).toBe("other 1")

      state = dudeReducer(state, { type: "poke", pool, rand: 0 })
      expect(state.bubble?.text).toBe("other 2")
    })

    it("builds personalized scripts from high-rated, low-rated, in-progress, wishlist, and total logs", () => {
      const logs = [
        { status: "completed", rating: 95, media: { title: "Spirited Away" } },
        { status: "completed", rating: 30, media: { title: "A Very Long Title That Should Be Truncated Cleanly" } },
        { status: "in progress", rating: null, media: { title: "Dune" } },
        { status: "wishlist", rating: null, media: { title: "Book 1" } },
        { status: "wishlist", rating: null, media: { title: "Book 2" } },
        { status: "wishlist", rating: null, media: { title: "Book 3" } },
      ]

      const scripts = buildLibraryScripts(logs)
      const flat = scripts.map((s) => s.join(" | "))

      expect(flat.some((s) => s.includes("Spirited Away") && s.includes("95/100"))).toBe(true)
      expect(flat.some((s) => s.includes("…") && s.includes("30"))).toBe(true)
      expect(flat.some((s) => s.includes("Dune"))).toBe(true)
      expect(flat.some((s) => s.includes("3") && s.includes("wishlist"))).toBe(true)
      expect(flat.some((s) => s.includes("6 logs"))).toBe(true)
    })

    it("builds tab-specific scripts for settings, stats, and search tabs", () => {
      for (const tab of ["settings", "stats", "collections", "mediaTypes", "bookSearch", "movieSearch"]) {
        const scripts = buildTabScripts(tab)
        expect(scripts.length).toBeGreaterThan(0)
        expect(scripts[0].length).toBeGreaterThanOrEqual(2)
      }
      expect(buildTabScripts("bookSearch")).toEqual(buildTabScripts("movieSearch"))
      expect(buildTabScripts("logs")).toEqual([])
      expect(buildTabScripts(undefined)).toEqual([])
    })
  })
})
