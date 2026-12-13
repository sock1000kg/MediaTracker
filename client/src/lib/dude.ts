// Pure logic behind the blue dude: the pixel grid, eye placement, blink timing
// and the sidebar poke state machine. Kept free of React so it can be tested alone.

/** DESIGN §4. `.` transparent, `A` outline, `B` body, `C` shade. */
export const DUDE_GRID: readonly string[] = [
  "...AAAAAAAAAA...",
  ".AAABBBBBBBBAAA.",
  "AACBBBBBBBBBBBAA",
  "ACCBBBBBBBBBBBBA",
  "ACBBBBBBBBBBBBBA",
  "ACBBBABBBBABBBBA",
  "ACBBBBBBBBBBBBBA",
  "ACBBAAAAAAAABBBA",
  "ACCABBBBBBBBABBA",
  "ACCBBBBBBBBBBBCA",
  "ACCCCCCAACCCCCCA",
  "AACCCCAAAACCCCAA",
  ".ACBBBA..ACBBBA.",
  ".ACCBBA..ACCBBA.",
  ".AACCAA..AACCAA.",
  "..AAAA....AAAA..",
]

export const OUTLINE_FILL = "#000"
export const BODY_FILL = "var(--dude)"
export const SHADE_FILL = "var(--dude-shade)"

export const EYE_ROW = 5
export const EYE_COLS = [5, 10] as const

export const FILL_BY_CHAR: Record<string, string> = {
  A: OUTLINE_FILL,
  B: BODY_FILL,
  C: SHADE_FILL,
}

export interface Rect {
  x: number
  y: number
  w: number
  h: number
  fill: string
}

/** The grid with the two eye pixels painted as body colour (the eyes are separate rects). */
export function baseGrid(): string[] {
  return DUDE_GRID.map((row, y) =>
    y === EYE_ROW
      ? row
        .split("")
        .map((c, x) => ((EYE_COLS as readonly number[]).includes(x) ? "B" : c))
        .join("")
      : row,
  )
}

/** Merge horizontal runs of the same colour into one rect each. */
export function gridToRuns(grid: readonly string[]): Rect[] {
  const rects: Rect[] = []
  grid.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      const c = row[x]
      let end = x
      while (end + 1 < row.length && row[end + 1] === c) end++
      const fill = FILL_BY_CHAR[c]
      if (fill) rects.push({ x, y, w: end - x + 1, h: 1, fill })
      x = end + 1
    }
  })
  return rects
}

/** One rect per pixel, no merging. Used to check the merged runs against the raw grid. */
export function gridToPixels(grid: readonly string[]): Rect[] {
  const rects: Rect[] = []
  grid.forEach((row, y) =>
    row.split("").forEach((c, x) => {
      const fill = FILL_BY_CHAR[c]
      if (fill) rects.push({ x, y, w: 1, h: 1, fill })
    }),
  )
  return rects
}

export type Mood = "idle" | "lookDown" | "lookAway" | "asleep"
export type Glance = "up" | "down" | "left" | "right" | null

/** Eye rects (outline colour) for a mood, with an optional glance that overrides idle. */
export function eyeRects(mood: Mood, glance: Glance): Rect[] {
  const mk = (x: number, y: number, w = 1): Rect => ({ x, y, w, h: 1, fill: OUTLINE_FILL })
  if (mood === "asleep") return [mk(4, EYE_ROW, 2), mk(10, EYE_ROW, 2)]
  let dx = 0
  let dy = 0
  if (mood === "lookDown") dy = 1
  else if (mood === "lookAway") dx = -1
  else if (glance === "up") dy = -1
  else if (glance === "down") dy = 1
  else if (glance === "left") dx = -1
  else if (glance === "right") dx = 1
  return EYE_COLS.map((c) => mk(c + dx, EYE_ROW + dy))
}

export const BLINK_MS = 120
export const SLOW_BLINK_MS = 400
export const REDUCED_BLINK_GAP_MS = 10_000

/** Delay before the next blink. `rand` is in [0, 1). */
export function nextBlinkDelay(reduced: boolean, rand: number): number {
  return reduced ? REDUCED_BLINK_GAP_MS : Math.round(4000 + rand * 7000)
}

/** One blink in eight is a double blink (never under reduced motion). */
export function isDoubleBlink(reduced: boolean, rand: number): boolean {
  return !reduced && rand < 1 / 8
}

// ---- Sidebar poke state machine -------------------------------------------------

/** Ordered sequence of speech-bubble lines played across consecutive pokes. */
export type DudeScript = readonly string[]

/** Built-in multi-line poke scripts always available regardless of tab or library state. */
export const CORE_SCRIPTS: readonly DudeScript[] = [
  ["hi.", "i'm spying on you.", "and judging."],
  ["that one was good. probably.", "i don't have hands. i can't really tell."],
  ["please stop touching me.", "ok i lied, keep going."],
  ["fun fact:", "...", "...", "...", "yea..."],
  ["i love you.", "would you believe me if i meant it?", "love, death and robots"],
  ["what do i do when you close this tab?", "i surrender myself to the absurdity of my world's limitation", "anyway, log something."],
  ["psst.", "closer.", "hydrate.", "drink from the bwita."],
]

/** Flattened view of {@link CORE_SCRIPTS}. */
export const POKE_LINES: readonly string[] = CORE_SCRIPTS.flat()

const SEARCH_TABS = new Set([
  "bookSearch",
  "musicSearch",
  "animeSearch",
  "movieSearch",
  "tvSearch",
  "gameSearch",
])

/** Returns page-specific poke scripts for the active sidebar tab, or an empty list if none apply. */
export function buildTabScripts(tab?: string): DudeScript[] {
  if (!tab) return []
  if (tab === "settings") return [["don't break anything in here.", "goofy.", "the settings are very omg.", "goofy."]]
  if (tab === "stats") return [["numbers go up.", "brain happy."]]
  if (tab === "collections") return [["ooh, organizing things and stuff.", "would be nice if i could do that with my life."]]
  if (tab === "mediaTypes") return [["making up new categories?", "good luck adding all those medias.", "i'll root for you."]]
  if (SEARCH_TABS.has(tab)) return [["adding another one to the pile?", "i won't judge.", "(i will.)"]]
  return []
}

function truncateTitle(title: string, max = 28): string {
  const trimmed = title.trim()
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1).trimEnd()}…`
}

/**
 * Derives personalized poke scripts from the user's cached logs (favorites, low ratings, in-progress, wishlist, total).
 * @param logs Minimal log entries from the query cache; long titles are truncated to fit the speech bubble.
 * @param rand Optional number in `[0, 1)` used to vary which matching log is picked (defaults to `0` for deterministic tests).
 */
export function buildLibraryScripts(
  logs: readonly { status?: string | null; rating?: number | null; media?: { title?: string | null } }[],
  rand = 0,
): DudeScript[] {
  const scripts: DudeScript[] = []
  const pick = <T,>(items: T[]): T | undefined =>
    items.length > 0 ? items[Math.min(items.length - 1, Math.floor(Math.max(0, rand) * items.length))] : undefined

  const favorite = pick(logs.filter((l) => l.rating != null && l.rating >= 85 && l.media?.title))
  if (favorite?.media?.title && favorite.rating != null) {
    scripts.push([
      `still thinking about ${truncateTitle(favorite.media.title)}?`,
      `${favorite.rating}/100 is pretty based for that one.`,
    ])
  }

  const roast = pick(logs.filter((l) => l.rating != null && l.rating <= 45 && l.media?.title))
  if (roast?.media?.title && roast.rating != null) {
    scripts.push([
      `you gave ${truncateTitle(roast.media.title)} a ${roast.rating}.`,
      "harsh.",
      "i respect the hussle tho.",
      "media consumption.",
      "even the bad ones",
    ])
  }

  const inProgress = pick(logs.filter((l) => l.status === "in progress" && l.media?.title))
  if (inProgress?.media?.title) {
    scripts.push([
      `${truncateTitle(inProgress.media.title)} is still waiting for you.`,
      "just saying.",
    ])
  }

  const wishlistCount = logs.filter((l) => l.status === "wishlist").length
  if (wishlistCount >= 3) {
    scripts.push([
      `${wishlistCount} things on your wishlist.`,
      "sure you'll get to them.",
      "definitely this weekend.",
    ])
  }

  if (logs.length >= 5) {
    scripts.push([
      `${logs.length} logs and counting.`,
      "i counted them all myself.",
    ])
  }

  return scripts
}
export const ENOUGH_LINE = "ok that's enough. i'm going to sleep"
export const LATE_NIGHT_LINE = "it's late. revenge me-time?"
export const LETTER_LINE = "a letter just unsealed!"
export const LETTER_MS = 5000
export const POKES_BEFORE_SLEEP = 12
export const BUBBLE_MS = 3000
export const LATE_NIGHT_MS = 5000
export const SLEEP_MS = 60_000
export const HOP_MS = 240
export const GLANCE_HOLD_MS = 1000

export const DUDE_SAY_EVENT = "dude:say"

/**
 * Broadcasts a one-off speech-bubble message to the sidebar mascot via `window`.
 * @param ms Optional display duration in milliseconds (defaults to {@link BUBBLE_MS} in the listener).
 */
export function dudeSay(text: string, ms?: number) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(DUDE_SAY_EVENT, { detail: { text, ms } }))
  }
}

export interface DudeState {
  /** Pokes since load (or since the last wake-up). */
  clicks: number
  /** Active multi-line script being played through. */
  activeScript: DudeScript | null
  /** Index of the next line within `activeScript`. */
  lineIndex: number
  /** Key of the last started script so we avoid repeating it back-to-back. */
  lastScriptKey: string | null
  /** Number of scripts started so far. */
  seenScripts: number
  asleep: boolean
  /** Bubble currently showing; `id` changes on every new bubble so the timer restarts. */
  bubble: { id: number; text: string; ms: number } | null
  bubbleCount: number
}

export const initialDudeState: DudeState = {
  clicks: 0,
  activeScript: null,
  lineIndex: 0,
  lastScriptKey: null,
  seenScripts: 0,
  asleep: false,
  bubble: null,
  bubbleCount: 0,
}

export type DudeAction =
  | { type: "poke"; pool?: readonly DudeScript[]; rand?: number }
  | { type: "hide" }
  | { type: "wake" }
  | { type: "say"; text: string; ms: number }

function withBubble(s: DudeState, text: string, ms: number): DudeState {
  const id = s.bubbleCount + 1
  return { ...s, bubbleCount: id, bubble: { id, text, ms } }
}

function scriptKey(script: DudeScript): string {
  return script.join("\n")
}

/**
 * Pure state machine for mascot pokes, multi-line script playback, announcements, and sleep cycles.
 * @param a For `"poke"`, pass `pool` to override {@link CORE_SCRIPTS} and `rand` in `[0, 1)` for deterministic selection.
 */
export function dudeReducer(s: DudeState, a: DudeAction): DudeState {
  switch (a.type) {
    case "poke": {
      if (s.asleep) return s
      const clicks = s.clicks + 1
      if (clicks >= POKES_BEFORE_SLEEP) {
        return withBubble(
          { ...s, clicks, asleep: true, activeScript: null, lineIndex: 0 },
          ENOUGH_LINE,
          BUBBLE_MS,
        )
      }
      if (s.activeScript && s.lineIndex < s.activeScript.length) {
        const text = s.activeScript[s.lineIndex]
        return withBubble(
          { ...s, clicks, lineIndex: s.lineIndex + 1 },
          text,
          BUBBLE_MS,
        )
      }
      const rawPool = a.pool && a.pool.length > 0 ? a.pool : CORE_SCRIPTS
      const nonEmpty = rawPool.filter((sc) => sc.length > 0)
      const pool = nonEmpty.length > 0 ? nonEmpty : CORE_SCRIPTS
      const candidates = pool.filter((sc) => scriptKey(sc) !== s.lastScriptKey)
      const choices = candidates.length > 0 ? candidates : pool
      const idx =
        a.rand !== undefined
          ? Math.min(choices.length - 1, Math.floor(Math.max(0, a.rand) * choices.length))
          : s.seenScripts % choices.length
      const picked = choices[idx]
      return withBubble(
        {
          ...s,
          clicks,
          activeScript: picked,
          lineIndex: 1,
          lastScriptKey: scriptKey(picked),
          seenScripts: s.seenScripts + 1,
        },
        picked[0],
        BUBBLE_MS,
      )
    }
    case "say":
      return withBubble(s, a.text, a.ms)
    case "hide":
      return s.bubble ? { ...s, bubble: null } : s
    case "wake":
      return { ...s, asleep: false, clicks: 0 }
  }
}

/** Local hour 1–4 inclusive (01:00–04:59). */
export function isLateNight(hour: number): boolean {
  return hour >= 1 && hour < 5
}
