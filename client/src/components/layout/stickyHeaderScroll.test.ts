import { describe, expect, it } from "vitest"
import {
  HEADER_HIDE_DELTA,
  HEADER_REVEAL_DELTA,
  nextStickyHeaderHidden,
  type StickyHeaderState,
} from "./stickyHeaderScroll"

describe("nextStickyHeaderHidden", () => {
  const maxScrollTop = 1000
  const headerHeight = 120

  it("stays visible while scrollTop <= headerHeight", () => {
    let state: StickyHeaderState = { hidden: false, anchor: 0 }

    state = nextStickyHeaderHidden(state, 50, maxScrollTop, headerHeight)
    expect(state).toEqual({ hidden: false, anchor: 50 })

    state = nextStickyHeaderHidden(state, 120, maxScrollTop, headerHeight)
    expect(state).toEqual({ hidden: false, anchor: 120 })
  })

  it("enforces a minimum reveal threshold of 24px when headerHeight is smaller", () => {
    let state: StickyHeaderState = { hidden: true, anchor: 100 }

    state = nextStickyHeaderHidden(state, 24, maxScrollTop, 10)
    expect(state).toEqual({ hidden: false, anchor: 24 })
  })

  it("hides after scrolling down by at least HEADER_HIDE_DELTA past headerHeight", () => {
    let state: StickyHeaderState = { hidden: false, anchor: headerHeight }

    // Just below hide delta -> remains visible, keeps anchor
    state = nextStickyHeaderHidden(
      state,
      headerHeight + HEADER_HIDE_DELTA - 1,
      maxScrollTop,
      headerHeight,
    )
    expect(state).toEqual({ hidden: false, anchor: headerHeight })

    // At hide delta -> hides and updates anchor
    const hideAt = headerHeight + HEADER_HIDE_DELTA
    state = nextStickyHeaderHidden(state, hideAt, maxScrollTop, headerHeight)
    expect(state).toEqual({ hidden: true, anchor: hideAt })
  })

  it("reveals after scrolling up by at least HEADER_REVEAL_DELTA", () => {
    let state: StickyHeaderState = { hidden: true, anchor: 300 }

    // Just below reveal delta -> stays hidden, keeps anchor
    state = nextStickyHeaderHidden(
      state,
      300 - (HEADER_REVEAL_DELTA - 1),
      maxScrollTop,
      headerHeight,
    )
    expect(state).toEqual({ hidden: true, anchor: 300 })

    // At reveal delta -> reveals and updates anchor
    const revealAt = 300 - HEADER_REVEAL_DELTA
    state = nextStickyHeaderHidden(state, revealAt, maxScrollTop, headerHeight)
    expect(state).toEqual({ hidden: false, anchor: revealAt })
  })

  it("clamps negative top overscroll and bottom rubber-band overscroll", () => {
    // Top overscroll (< 0) clamps to 0 and keeps header visible
    const topState = nextStickyHeaderHidden({ hidden: true, anchor: 200 }, -40, maxScrollTop, headerHeight)
    expect(topState).toEqual({ hidden: false, anchor: 0 })

    // Bottom overscroll (> maxScrollTop) clamps to maxScrollTop and does not reveal on bounce-back to maxScrollTop
    let bottomState: StickyHeaderState = { hidden: true, anchor: maxScrollTop }
    bottomState = nextStickyHeaderHidden(bottomState, maxScrollTop + 80, maxScrollTop, headerHeight)
    expect(bottomState).toEqual({ hidden: true, anchor: maxScrollTop })

    // Bouncing back to maxScrollTop has delta 0, so header stays hidden
    bottomState = nextStickyHeaderHidden(bottomState, maxScrollTop, maxScrollTop, headerHeight)
    expect(bottomState).toEqual({ hidden: true, anchor: maxScrollTop })
  })

  it("resets anchor on direction reversal so small oscillations do not drift across thresholds", () => {
    // While visible, scrolling slightly up moves anchor up (smaller scrollTop)
    let visibleState: StickyHeaderState = { hidden: false, anchor: 250 }
    visibleState = nextStickyHeaderHidden(visibleState, 240, maxScrollTop, headerHeight)
    expect(visibleState).toEqual({ hidden: false, anchor: 240 })

    // Now scrolling down to 260 is only +20 from 240 (< 28), so stays visible
    visibleState = nextStickyHeaderHidden(visibleState, 260, maxScrollTop, headerHeight)
    expect(visibleState).toEqual({ hidden: false, anchor: 240 })

    // While hidden, scrolling further down advances anchor
    let hiddenState: StickyHeaderState = { hidden: true, anchor: 300 }
    hiddenState = nextStickyHeaderHidden(hiddenState, 340, maxScrollTop, headerHeight)
    expect(hiddenState).toEqual({ hidden: true, anchor: 340 })

    // Small upward jitter from 340 to 330 (-10 > -16) stays hidden
    hiddenState = nextStickyHeaderHidden(hiddenState, 330, maxScrollTop, headerHeight)
    expect(hiddenState).toEqual({ hidden: true, anchor: 340 })
  })
})
