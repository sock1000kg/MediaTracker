export const HEADER_HIDE_DELTA = 28
export const HEADER_REVEAL_DELTA = 16

export interface StickyHeaderState {
  hidden: boolean
  anchor: number
}

/**
 * Computes the next visibility state for a sticky translateY header inside a scroll container.
 * - Clamps scrollTop to [0, maxScrollTop] to ignore iOS top/bottom rubber-band overscroll.
 * - Never hides while scrollTop <= headerHeight (dynamic threshold from actual header height).
 * - Uses small fixed thumb-jitter deltas (28px hide / 16px reveal) and resets anchor on direction reversal.
 */
export function nextStickyHeaderHidden(
  prev: StickyHeaderState,
  scrollTop: number,
  maxScrollTop: number,
  headerHeight: number,
): StickyHeaderState {
  const clamped = Math.min(Math.max(0, maxScrollTop), Math.max(0, scrollTop))
  const revealThreshold = Math.max(24, headerHeight)

  if (clamped <= revealThreshold) {
    return { hidden: false, anchor: clamped }
  }

  const delta = clamped - prev.anchor
  if (!prev.hidden && delta >= HEADER_HIDE_DELTA) {
    return { hidden: true, anchor: clamped }
  }
  if (prev.hidden && delta <= -HEADER_REVEAL_DELTA) {
    return { hidden: false, anchor: clamped }
  }
  if (!prev.hidden && clamped < prev.anchor) {
    return { hidden: false, anchor: clamped }
  }
  if (prev.hidden && clamped > prev.anchor) {
    return { hidden: true, anchor: clamped }
  }
  return prev
}
