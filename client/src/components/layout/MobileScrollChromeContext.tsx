/**
 * Coordinates scroll-driven hide/reveal of mobile navigation and PageShell headers.
 *
 * Active only below the desktop breakpoint. Collapsing headers grows the scroll
 * container and clamps scrollTop downward, so every visibility toggle arms a 260ms
 * transition cooldown and re-anchors on the next scroll event to prevent bounce loops.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react"

export const CHROME_REVEAL_TOP = 24
export const CHROME_HIDE_DELTA = 28
export const CHROME_REVEAL_DELTA = 16
export const MIN_SCROLLABLE_OVERFLOW = 520
export const CHROME_BOTTOM_BUFFER = 120
export const CHROME_TRANSITION_LOCK_MS = 260

export interface ScrollChromeState {
  hidden: boolean
  anchor: number
}

export interface ContentScrollMetrics {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}

/**
 * Computes the next mobile chrome visibility state from a scroll offset.
 * Uses directional hysteresis so small jitter or iOS rubber-band bounce does
 * not cause flicker. When `maxScrollTop` is provided, chrome only hides if
 * the container has enough overflow to remain scrollable after collapsing.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function nextChromeHidden(
  prev: ScrollChromeState,
  scrollTop: number,
  maxScrollTop?: number,
): ScrollChromeState {
  const clamped =
    maxScrollTop !== undefined
      ? Math.min(maxScrollTop, Math.max(0, scrollTop))
      : Math.max(0, scrollTop)
  if (clamped <= CHROME_REVEAL_TOP) {
    return { hidden: false, anchor: clamped }
  }
  // Freeze chrome state near the bottom so overscroll rubber-banding cannot pop the header back in.
  if (maxScrollTop !== undefined && maxScrollTop - clamped < CHROME_BOTTOM_BUFFER) {
    return prev
  }
  const delta = clamped - prev.anchor
  if (!prev.hidden && delta >= CHROME_HIDE_DELTA) {
    if (maxScrollTop !== undefined && maxScrollTop < MIN_SCROLLABLE_OVERFLOW) {
      return prev
    }
    return { hidden: true, anchor: clamped }
  }
  if (prev.hidden && delta <= -CHROME_REVEAL_DELTA) {
    return { hidden: false, anchor: clamped }
  }
  // Reset the anchor on direction reversal so small oscillations do not drift across thresholds.
  if (!prev.hidden && clamped < prev.anchor) {
    return { hidden: false, anchor: clamped }
  }
  if (prev.hidden && clamped > prev.anchor) {
    return { hidden: true, anchor: clamped }
  }
  return prev
}

interface MobileScrollChromeValue {
  chromeHidden: boolean
  onContentScroll?: (metrics: ContentScrollMetrics) => void
  showChrome?: () => void
}

const DEFAULT_VALUE: MobileScrollChromeValue = {
  chromeHidden: false,
}

const MobileScrollChromeContext = createContext<MobileScrollChromeValue>(DEFAULT_VALUE)

interface MobileScrollChromeProviderProps {
  isDesktop: boolean
  resetKey: string
  children: ReactNode
}

export function MobileScrollChromeProvider({
  isDesktop,
  resetKey,
  children,
}: MobileScrollChromeProviderProps) {
  const [hidden, setHidden] = useState(false)
  const stateRef = useRef<ScrollChromeState>({ hidden: false, anchor: 0 })
  const lockUntilRef = useRef(0)
  const needsReanchorRef = useRef(false)

  useEffect(() => {
    stateRef.current = { hidden: false, anchor: 0 }
    lockUntilRef.current = 0
    needsReanchorRef.current = false
    setHidden(false)
  }, [isDesktop, resetKey])

  const showChrome = useCallback(() => {
    if (!stateRef.current.hidden) return
    stateRef.current = { hidden: false, anchor: stateRef.current.anchor }
    lockUntilRef.current = Date.now() + CHROME_TRANSITION_LOCK_MS
    needsReanchorRef.current = true
    setHidden(false)
  }, [])

  const onContentScroll = useCallback(
    (metrics: ContentScrollMetrics) => {
      if (isDesktop) return
      const now = Date.now()
      // Ignore synthetic scroll events fired while the 200ms header collapse resizes the container.
      if (now < lockUntilRef.current) return
      // Re-anchor once after cooldown so the clamped scroll offset does not trigger an immediate flip.
      if (needsReanchorRef.current) {
        needsReanchorRef.current = false
        const clamped = Math.max(0, metrics.scrollTop)
        const nextHidden = clamped <= CHROME_REVEAL_TOP ? false : stateRef.current.hidden
        stateRef.current = { hidden: nextHidden, anchor: clamped }
        setHidden((prev) => (prev === nextHidden ? prev : nextHidden))
        return
      }
      const maxScrollTop = Math.max(0, metrics.scrollHeight - metrics.clientHeight)
      const prev = stateRef.current
      const next = nextChromeHidden(prev, metrics.scrollTop, maxScrollTop)
      stateRef.current = next
      if (next.hidden !== prev.hidden) {
        lockUntilRef.current = now + CHROME_TRANSITION_LOCK_MS
        needsReanchorRef.current = true
      }
      setHidden((current) => (current === next.hidden ? current : next.hidden))
    },
    [isDesktop],
  )

  return (
    <MobileScrollChromeContext.Provider
      value={{
        chromeHidden: isDesktop ? false : hidden,
        onContentScroll,
        showChrome,
      }}
    >
      {children}
    </MobileScrollChromeContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useMobileScrollChrome(): MobileScrollChromeValue {
  return useContext(MobileScrollChromeContext)
}
