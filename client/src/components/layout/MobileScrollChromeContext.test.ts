import { describe, expect, it } from "vitest"
import {
  CHROME_BOTTOM_BUFFER,
  CHROME_HIDE_DELTA,
  CHROME_REVEAL_DELTA,
  CHROME_REVEAL_TOP,
  MIN_SCROLLABLE_OVERFLOW,
  nextChromeHidden,
  type ScrollChromeState,
} from "./MobileScrollChromeContext"

describe("nextChromeHidden", () => {
  it("always reveals chrome when scrollTop is at or below the top threshold", () => {
    const hidden: ScrollChromeState = { hidden: true, anchor: 200 }
    expect(nextChromeHidden(hidden, CHROME_REVEAL_TOP)).toEqual({
      hidden: false,
      anchor: CHROME_REVEAL_TOP,
    })
    expect(nextChromeHidden(hidden, 0)).toEqual({ hidden: false, anchor: 0 })
    expect(nextChromeHidden(hidden, -12)).toEqual({ hidden: false, anchor: 0 })
  })

  it("hides chrome when scrolling down by at least 28px past the top threshold", () => {
    const initial: ScrollChromeState = { hidden: false, anchor: 40 }
    expect(nextChromeHidden(initial, 40 + CHROME_HIDE_DELTA - 1)).toEqual(initial)
    expect(nextChromeHidden(initial, 40 + CHROME_HIDE_DELTA)).toEqual({
      hidden: true,
      anchor: 40 + CHROME_HIDE_DELTA,
    })
  })

  it("reveals chrome when scrolling up by at least 16px while hidden", () => {
    const hidden: ScrollChromeState = { hidden: true, anchor: 200 }
    expect(nextChromeHidden(hidden, 200 - CHROME_REVEAL_DELTA + 1)).toEqual(hidden)
    expect(nextChromeHidden(hidden, 200 - CHROME_REVEAL_DELTA)).toEqual({
      hidden: false,
      anchor: 200 - CHROME_REVEAL_DELTA,
    })
  })

  it("resets the anchor when scrolling past it in the opposite direction", () => {
    let state: ScrollChromeState = { hidden: false, anchor: 100 }
    // Down 20px (below 28px threshold) stays visible with original anchor
    state = nextChromeHidden(state, 120)
    expect(state).toEqual({ hidden: false, anchor: 100 })
    // Scrolling back up past the anchor resets anchor while staying visible
    state = nextChromeHidden(state, 90)
    expect(state).toEqual({ hidden: false, anchor: 90 })
    // Now down 20px from 90 (to 110) is still below 28px delta from new anchor
    state = nextChromeHidden(state, 110)
    expect(state).toEqual({ hidden: false, anchor: 90 })
    // Down 28px from 90 (to 118) hides
    state = nextChromeHidden(state, 118)
    expect(state).toEqual({ hidden: true, anchor: 118 })
  })

  it("does not hide chrome when scrollable overflow is below MIN_SCROLLABLE_OVERFLOW", () => {
    const initial: ScrollChromeState = { hidden: false, anchor: 40 }
    expect(
      nextChromeHidden(initial, 40 + CHROME_HIDE_DELTA + 20, MIN_SCROLLABLE_OVERFLOW - 1),
    ).toEqual(initial)
    expect(
      nextChromeHidden(initial, 40 + CHROME_HIDE_DELTA + 20, MIN_SCROLLABLE_OVERFLOW),
    ).toEqual({
      hidden: true,
      anchor: 40 + CHROME_HIDE_DELTA + 20,
    })
  })

  it("does not hide chrome when scrollTop is within CHROME_BOTTOM_BUFFER of maxScrollTop", () => {
    const maxScrollTop = MIN_SCROLLABLE_OVERFLOW + 100
    const initial: ScrollChromeState = { hidden: false, anchor: maxScrollTop - CHROME_BOTTOM_BUFFER - 40 }
    const withinBuffer = maxScrollTop - CHROME_BOTTOM_BUFFER + 1
    expect(nextChromeHidden(initial, withinBuffer, maxScrollTop)).toEqual(initial)

    const atBuffer = maxScrollTop - CHROME_BOTTOM_BUFFER
    expect(nextChromeHidden(initial, atBuffer, maxScrollTop)).toEqual({
      hidden: true,
      anchor: atBuffer,
    })
  })

  it("does not reveal chrome on bottom rubber-band bounce within CHROME_BOTTOM_BUFFER", () => {
    const maxScrollTop = MIN_SCROLLABLE_OVERFLOW + 400
    const hiddenAtBottom: ScrollChromeState = { hidden: true, anchor: maxScrollTop - CHROME_BOTTOM_BUFFER }

    // Overscrolling past maxScrollTop and bouncing back inside the buffer keeps chrome hidden
    const overscrolled = nextChromeHidden(hiddenAtBottom, maxScrollTop + 60, maxScrollTop)
    expect(overscrolled).toEqual(hiddenAtBottom)

    const bounced = nextChromeHidden(overscrolled, maxScrollTop - CHROME_BOTTOM_BUFFER + 1, maxScrollTop)
    expect(bounced).toEqual(hiddenAtBottom)

    // Scrolling up past the bottom buffer reveals chrome cleanly
    const scrolledUp = maxScrollTop - CHROME_BOTTOM_BUFFER - CHROME_REVEAL_DELTA
    expect(nextChromeHidden(bounced, scrolledUp, maxScrollTop)).toEqual({
      hidden: false,
      anchor: scrolledUp,
    })
  })
})
