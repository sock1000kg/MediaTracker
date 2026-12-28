/**
 * Shared Canvas 2D export kit for Stats Recap and Collection Poster PNGs.
 *
 * Renders directly onto HTML5 Canvas using DESIGN.md hex tokens (no DOM capture
 * library, no Tailwind v4 oklch issues). Cover loading tries direct browser CORS
 * first (crossOrigin="anonymous") and falls back to GET /media/image-proxy with
 * bounded concurrency (4 requests at a time).
 */
import { apiFetchBlob } from "@/api/clientWrapper"
import { DUDE_GRID } from "@/lib/dude"
import { coverCandidates, coverToken } from "@/lib/mediaView"
import type { RatingBucket } from "@/lib/stats"

export type ExportTheme = "light" | "dark"
export type ExportAspect = "square" | "story"
export type ExportCoverFit = "cover" | "contain"

export interface ExportPalette {
  bg: string
  card: string
  muted: string
  fg: string
  fgMuted: string
  border: string
  borderStrong: string
  primary: string
  tag: string
  tagFg: string
  charts: readonly [string, string, string, string, string]
  otherChart: string
  coverFills: readonly string[]
  coverInk: string
  dudeBody: string
  dudeShade: string
  dudeOutline: string
}

export const EXPORT_PALETTES: Record<ExportTheme, ExportPalette> = {
  light: {
    bg: "#f4efe6",
    card: "#fbf8f2",
    muted: "#ebe3d5",
    fg: "#2b2520",
    fgMuted: "#6b5f55",
    border: "#ddd2c2",
    borderStrong: "#968777",
    primary: "#a8481f",
    tag: "#f1e4cc",
    tagFg: "#7a4a12",
    charts: ["#a8481f", "#23707f", "#b8862b", "#6b7d4a", "#7d4f5a"],
    otherChart: "#968777",
    coverFills: ["#eadfd0", "#dde5e4", "#ebe2cc", "#e0e4d5", "#e8dde0", "#e4ded6"],
    coverInk: "#3a3028",
    dudeBody: "#29c7df",
    dudeShade: "#327d8d",
    dudeOutline: "#000000",
  },
  dark: {
    bg: "#1d1916",
    card: "#26211d",
    muted: "#2e2823",
    fg: "#ece3d6",
    fgMuted: "#a89a8b",
    border: "#3a332d",
    borderStrong: "#7a6d62",
    primary: "#e08a5a",
    tag: "#3a2e20",
    tagFg: "#e8c48f",
    charts: ["#e08a5a", "#5fc9d9", "#d4a44a", "#8fa66a", "#b07b87"],
    otherChart: "#7a6d62",
    coverFills: ["#352d25", "#243033", "#362f22", "#2b3124", "#33272a", "#2f2b27"],
    coverInk: "#ece3d6",
    dudeBody: "#29c7df",
    dudeShade: "#327d8d",
    dudeOutline: "#000000",
  },
}

export const FONT_DISPLAY = '"Fraunces", Georgia, "Times New Roman", serif'
export const FONT_SANS = '"Figtree", system-ui, -apple-system, sans-serif'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

export interface StampLines {
  top: string
  main: string
  bottom: string
}

export interface CoverFallback {
  title: string
  badge?: string | null
  typeLabel?: string | null
  seed?: string
  fit?: ExportCoverFit
}

export function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.lineTo(x + w - radius, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius)
  ctx.lineTo(x + w, y + h - radius)
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h)
  ctx.lineTo(x + radius, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius)
  ctx.lineTo(x, y + radius)
  ctx.quadraticCurveTo(x, y, x + radius, y)
  ctx.closePath()
}

export function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return ""
  if (ctx.measureText(text).width <= maxWidth) return text
  const ellipsis = "…"
  let low = 0
  let high = text.length
  let best = ellipsis
  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    const candidate = `${text.slice(0, mid).trimEnd()}${ellipsis}`
    if (ctx.measureText(candidate).width <= maxWidth) {
      best = candidate
      low = mid + 1
    } else {
      high = mid - 1
    }
  }
  return best
}

function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(blob)
    const img = new Image()
    const done = (result: HTMLImageElement | null) => {
      URL.revokeObjectURL(objectUrl)
      resolve(result)
    }
    img.onload = () => done(img)
    img.onerror = () => done(null)
    img.src = objectUrl
  })
}

function loadImageDirectCors(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = "anonymous"
    img.decoding = "async"
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

export async function loadProxiedImage(url: string): Promise<HTMLImageElement | null> {
  const candidates = coverCandidates(url)
  for (const candidate of candidates) {
    const direct = await loadImageDirectCors(candidate)
    if (direct) return direct

    try {
      const blob = await apiFetchBlob(`/media/image-proxy?url=${encodeURIComponent(candidate)}`)
      const img = await loadImageFromBlob(blob)
      if (img) return img
    } catch {
      // Try next fallback candidate, never throw on a single missing/blocked cover.
    }
  }
  return null
}

const MAX_COVER_CONCURRENCY = 4

export async function loadCoverImages(
  items: ReadonlyArray<{ id: string; imageUrl?: string | null }>,
): Promise<Map<string, HTMLImageElement | null>> {
  const result = new Map<string, HTMLImageElement | null>()
  const uniqueUrls = new Map<string, Promise<HTMLImageElement | null>>()
  const queue: Array<{ id: string; imageUrl: string }> = []

  for (const item of items) {
    if (!item.imageUrl) {
      result.set(item.id, null)
    } else {
      queue.push({ id: item.id, imageUrl: item.imageUrl })
    }
  }

  let nextIdx = 0
  const workerCount = Math.min(MAX_COVER_CONCURRENCY, queue.length)
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIdx < queue.length) {
      const current = queue[nextIdx++]
      let pending = uniqueUrls.get(current.imageUrl)
      if (!pending) {
        pending = loadProxiedImage(current.imageUrl)
        uniqueUrls.set(current.imageUrl, pending)
      }
      result.set(current.id, await pending)
    }
  })

  await Promise.all(workers)
  return result
}

export function drawPaperBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: ExportPalette,
  theme: ExportTheme,
): void {
  ctx.fillStyle = palette.bg
  ctx.fillRect(0, 0, w, h)

  if (theme === "dark") {
    const glow = ctx.createRadialGradient(w * 0.08, h * 0.04, 0, w * 0.08, h * 0.04, Math.max(w, h) * 0.72)
    glow.addColorStop(0, "rgba(224, 138, 90, 0.11)")
    glow.addColorStop(0.55, "rgba(224, 138, 90, 0.03)")
    glow.addColorStop(1, "rgba(224, 138, 90, 0)")
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, w, h)
  } else {
    const warmth = ctx.createRadialGradient(w * 0.5, 0, 0, w * 0.5, 0, Math.max(w, h) * 0.85)
    warmth.addColorStop(0, "rgba(255, 250, 240, 0.45)")
    warmth.addColorStop(1, "rgba(255, 250, 240, 0)")
    ctx.fillStyle = warmth
    ctx.fillRect(0, 0, w, h)
  }
}

export function drawLibraryCardFrame(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  palette: ExportPalette,
): void {
  const { x, y, w, h } = rect
  const radius = 20

  ctx.save()
  ctx.shadowColor = "rgba(43, 37, 32, 0.10)"
  ctx.shadowBlur = 28
  ctx.shadowOffsetY = 8
  roundedRectPath(ctx, x, y, w, h, radius)
  ctx.fillStyle = palette.card
  ctx.fill()
  ctx.restore()

  ctx.save()
  roundedRectPath(ctx, x, y, w, h, radius)
  ctx.clip()
  ctx.fillStyle = palette.primary
  ctx.fillRect(x, y, w, 10)
  ctx.restore()

  roundedRectPath(ctx, x, y, w, h, radius)
  ctx.strokeStyle = palette.borderStrong
  ctx.lineWidth = 2
  ctx.stroke()
}

export function drawInkStamp(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  lines: StampLines,
  palette: ExportPalette,
): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.rotate((-4 * Math.PI) / 180)

  ctx.font = `600 13px ${FONT_SANS}`
  const topW = ctx.measureText(lines.top.toUpperCase()).width
  ctx.font = `600 28px ${FONT_DISPLAY}`
  const mainW = ctx.measureText(lines.main).width
  ctx.font = `600 13px ${FONT_SANS}`
  const botW = ctx.measureText(lines.bottom.toUpperCase()).width

  const w = Math.max(176, Math.ceil(Math.max(topW, mainW, botW) + 38))
  const h = 90

  roundedRectPath(ctx, -w / 2, -h / 2, w, h, 8)
  ctx.fillStyle = palette.card
  ctx.fill()
  ctx.strokeStyle = palette.primary
  ctx.lineWidth = 2.5
  ctx.stroke()

  roundedRectPath(ctx, -w / 2 + 5, -h / 2 + 5, w - 10, h - 10, 5)
  ctx.strokeStyle = palette.primary
  ctx.globalAlpha = 0.45
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.globalAlpha = 1

  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillStyle = palette.primary

  ctx.font = `600 12px ${FONT_SANS}`
  ctx.fillText(lines.top.toUpperCase(), 0, -24)

  ctx.font = `600 27px ${FONT_DISPLAY}`
  ctx.fillText(lines.main, 0, 2)

  ctx.font = `600 12px ${FONT_SANS}`
  ctx.fillText(lines.bottom.toUpperCase(), 0, 26)

  ctx.restore()
}

export function drawBlueDude(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  theme: ExportTheme,
): void {
  const palette = EXPORT_PALETTES[theme]
  const px = Math.max(1, Math.round(size / 16))
  const fillByChar: Record<string, string> = {
    A: palette.dudeOutline,
    B: palette.dudeBody,
    C: palette.dudeShade,
  }

  ctx.save()
  ctx.imageSmoothingEnabled = false
  if (theme === "dark") {
    ctx.shadowColor = "rgba(236, 227, 214, 0.75)"
    ctx.shadowBlur = 2
  }
  for (let row = 0; row < DUDE_GRID.length; row++) {
    const line = DUDE_GRID[row]
    for (let col = 0; col < line.length; col++) {
      const fill = fillByChar[line[col]]
      if (!fill) continue
      ctx.fillStyle = fill
      ctx.fillRect(Math.round(x + col * px), Math.round(y + row * px), px, px)
    }
  }
  ctx.restore()
}

function wrapTitleLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return ["Untitled"]
  const lines: string[] = []
  let current = ""

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
    } else if (!current) {
      lines.push(truncateText(ctx, word, maxWidth))
      if (lines.length === maxLines) return lines
    } else {
      lines.push(current)
      if (lines.length === maxLines) {
        lines[maxLines - 1] = truncateText(ctx, `${lines[maxLines - 1]} ${word}`, maxWidth)
        return lines
      }
      current = word
    }
  }
  if (current) lines.push(truncateText(ctx, current, maxWidth))
  return lines.slice(0, maxLines)
}

export function drawCoverTile(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  img: HTMLImageElement | null | undefined,
  fallback: CoverFallback,
  palette: ExportPalette,
): void {
  const { x, y, w, h } = rect
  const radius = 8

  ctx.save()
  roundedRectPath(ctx, x, y, w, h, radius)
  ctx.clip()

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    ctx.fillStyle = palette.muted
    ctx.fillRect(x, y, w, h)

    if (fallback.fit === "contain") {
      const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight)
      const dw = img.naturalWidth * scale
      const dh = img.naturalHeight * scale
      const dx = x + (w - dw) / 2
      const dy = y + (h - dh) / 2
      ctx.drawImage(img, dx, dy, dw, dh)
    } else {
      const imgRatio = img.naturalWidth / img.naturalHeight
      const boxRatio = w / h
      let sx = 0
      let sy = 0
      let sw = img.naturalWidth
      let sh = img.naturalHeight
      if (imgRatio > boxRatio) {
        sw = img.naturalHeight * boxRatio
        sx = (img.naturalWidth - sw) / 2
      } else if (imgRatio < boxRatio) {
        sh = img.naturalWidth / boxRatio
        sy = (img.naturalHeight - sh) / 2
      }
      ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h)
    }
  } else {
    const colorIdx = (coverToken(fallback.seed ?? fallback.title) - 1) % palette.coverFills.length
    ctx.fillStyle = palette.coverFills[colorIdx]
    ctx.fillRect(x, y, w, h)

    ctx.strokeStyle = palette.borderStrong
    ctx.globalAlpha = 0.25
    ctx.lineWidth = 1
    ctx.strokeRect(x + 8, y + 8, w - 16, h - 16)
    ctx.globalAlpha = 1

    const initial = fallback.title.trim().charAt(0).toUpperCase() || "?"
    ctx.fillStyle = palette.coverInk
    ctx.globalAlpha = 0.22
    ctx.font = `600 ${Math.round(Math.min(w, h) * 0.42)}px ${FONT_DISPLAY}`
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(initial, x + w / 2, y + h * 0.42)
    ctx.globalAlpha = 1

    const pad = 12
    ctx.fillStyle = palette.coverInk
    ctx.font = `600 ${Math.max(12, Math.min(16, Math.round(w * 0.1)))}px ${FONT_DISPLAY}`
    ctx.textAlign = "center"
    ctx.textBaseline = "top"
    const lines = wrapTitleLines(ctx, fallback.title, w - pad * 2, 3)
    const lineH = Math.max(15, Math.min(20, Math.round(w * 0.125)))
    const startY = y + h * 0.56 - ((lines.length - 1) * lineH) / 2
    lines.forEach((line, i) => {
      ctx.fillText(line, x + w / 2, startY + i * lineH)
    })

    if (fallback.typeLabel) {
      ctx.font = `600 10px ${FONT_SANS}`
      ctx.fillStyle = palette.fgMuted
      ctx.textBaseline = "bottom"
      ctx.fillText(truncateText(ctx, fallback.typeLabel.toUpperCase(), w - pad * 2), x + w / 2, y + h - 12)
    }
  }

  if (fallback.badge) {
    ctx.font = `600 13px ${FONT_SANS}`
    const label = fallback.badge
    const pillW = ctx.measureText(label).width + 14
    const pillH = 24
    const px = x + w - pillW - 8
    const py = y + 8
    roundedRectPath(ctx, px, py, pillW, pillH, 999)
    ctx.fillStyle = "rgba(29, 25, 22, 0.84)"
    ctx.fill()
    ctx.fillStyle = "#f4efe6"
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(label, px + pillW / 2, py + pillH / 2 + 0.5)
  }

  ctx.restore()

  roundedRectPath(ctx, x, y, w, h, radius)
  ctx.strokeStyle = palette.border
  ctx.lineWidth = 1.25
  ctx.stroke()
}

export function drawRatingHistogram(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  buckets: readonly RatingBucket[],
  palette: ExportPalette,
): void {
  const { x, y, w, h } = rect
  const labelSpace = 22
  const chartH = Math.max(24, h - labelSpace)
  const maxCount = Math.max(1, ...buckets.map((b) => b.count))
  const count = Math.max(1, buckets.length)
  const gap = Math.max(4, Math.round(w * 0.015))
  const barW = Math.max(4, (w - gap * (count - 1)) / count)

  // Baseline
  ctx.fillStyle = palette.borderStrong
  ctx.fillRect(x, y + chartH, w, 1.5)

  buckets.forEach((b, i) => {
    const bx = x + i * (barW + gap)
    const bh = b.count > 0 ? Math.max(4, Math.round((b.count / maxCount) * (chartH - 10))) : 2
    const by = y + chartH - bh
    ctx.fillStyle = b.count > 0 ? palette.primary : palette.border
    roundedRectPath(ctx, bx, by, barW, bh, 3)
    ctx.fill()
  })

  ctx.font = `500 11px ${FONT_SANS}`
  ctx.fillStyle = palette.fgMuted
  ctx.textBaseline = "top"
  ctx.textAlign = "left"
  ctx.fillText("0", x, y + chartH + 6)
  ctx.textAlign = "center"
  ctx.fillText("50", x + w / 2, y + chartH + 6)
  ctx.textAlign = "right"
  ctx.fillText("100", x + w, y + chartH + 6)
}

export function downloadCanvasPng(canvas: HTMLCanvasElement, filename: string): void {
  const trigger = (href: string, revoke?: () => void) => {
    const a = document.createElement("a")
    a.href = href
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    if (revoke) setTimeout(revoke, 1000)
  }

  if (typeof canvas.toBlob === "function") {
    canvas.toBlob((blob) => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      trigger(url, () => URL.revokeObjectURL(url))
    }, "image/png")
    return
  }

  trigger(canvas.toDataURL("image/png"))
}
