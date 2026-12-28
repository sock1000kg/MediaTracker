/**
 * Library Checkout Card Canvas 2D renderer for Stats Recap exports.
 *
 * Renders RecapData in Square (1080x1080) and Story (1080x1920) formats.
 */
import {
  EXPORT_PALETTES,
  FONT_DISPLAY,
  FONT_SANS,
  drawBlueDude,
  drawCoverTile,
  drawInkStamp,
  drawLibraryCardFrame,
  drawPaperBackground,
  drawRatingHistogram,
  roundedRectPath,
  truncateText,
  type ExportAspect,
  type ExportCoverFit,
  type ExportPalette,
  type ExportTheme,
  type Rect,
} from "@/lib/exportCanvas"
import type {
  RecapBreakdownSegment,
  RecapCoverItem,
  RecapData,
  RecapFactRow,
  RecapLedgerItem,
} from "@/lib/recapData"

export interface RenderRecapOptions {
  theme: ExportTheme
  aspect: ExportAspect
  showTitles?: boolean
  showRatings?: boolean
  coverFit?: ExportCoverFit
}

export function recapCoverRatio(scope: string): number {
  const normalized = scope.trim().toLowerCase()
  if (normalized === "music" || normalized === "boardgame") return 1
  if (normalized === "game") return 0.65
  return 1.4
}

function drawSectionHeading(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  palette: ExportPalette,
): void {
  ctx.font = `600 12px ${FONT_SANS}`
  ctx.fillStyle = palette.fgMuted
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.fillText(text, x, y)
}

function drawFactRows(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  rowH: number,
  facts: RecapFactRow[],
  palette: ExportPalette,
): void {
  facts.forEach((fact, idx) => {
    const cy = y + idx * rowH + rowH / 2

    ctx.font = `500 15px ${FONT_SANS}`
    ctx.fillStyle = palette.fgMuted
    ctx.textAlign = "left"
    ctx.textBaseline = "middle"
    const labelW = ctx.measureText(fact.label).width
    ctx.fillText(fact.label, x, cy)

    ctx.font = `600 16px ${FONT_SANS}`
    ctx.fillStyle = palette.fg
    ctx.textAlign = "right"
    const maxValW = Math.max(80, w - labelW - 28)
    const valText = truncateText(ctx, fact.value, maxValW)
    const valW = ctx.measureText(valText).width
    ctx.fillText(valText, x + w, cy)

    const dotStart = x + labelW + 12
    const dotEnd = x + w - valW - 12
    if (dotEnd > dotStart + 12) {
      ctx.save()
      ctx.strokeStyle = palette.borderStrong
      ctx.globalAlpha = 0.45
      ctx.lineWidth = 1.5
      ctx.setLineDash([2, 6])
      ctx.beginPath()
      ctx.moveTo(dotStart, cy + 1)
      ctx.lineTo(dotEnd, cy + 1)
      ctx.stroke()
      ctx.restore()
    }
  })
}

function drawBreakdownBar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  segments: RecapBreakdownSegment[],
  palette: ExportPalette,
): number {
  const barH = 18
  roundedRectPath(ctx, x, y, w, barH, 999)
  ctx.save()
  ctx.clip()
  ctx.fillStyle = palette.muted
  ctx.fillRect(x, y, w, barH)

  let cursor = x
  segments.forEach((seg, idx) => {
    const sw = idx === segments.length - 1 ? x + w - cursor : Math.max(6, (seg.pct / 100) * w)
    ctx.fillStyle = palette.charts[idx % palette.charts.length]
    ctx.fillRect(cursor, y, sw, barH)
    cursor += sw
  })
  ctx.restore()

  const legendFontSize = segments.length > 4 ? 12 : 13
  const rowStep = segments.length > 4 ? 20 : 22
  const itemGap = segments.length > 4 ? 14 : 18
  let lx = x
  let ly = y + barH + 14
  const maxX = x + w
  ctx.font = `500 ${legendFontSize}px ${FONT_SANS}`
  ctx.textBaseline = "middle"
  ctx.textAlign = "left"

  segments.forEach((seg, idx) => {
    const label = `${seg.label} ${Math.round(seg.pct)}%`
    const itemW = 14 + ctx.measureText(label).width + itemGap
    if (lx + itemW > maxX && lx > x) {
      lx = x
      ly += rowStep
    }
    ctx.fillStyle = palette.charts[idx % palette.charts.length]
    roundedRectPath(ctx, lx, ly - 5, 10, 10, 3)
    ctx.fill()
    ctx.fillStyle = palette.fg
    ctx.fillText(label, lx + 16, ly)
    lx += itemW
  })

  return ly + 16 - y
}

interface CoverRowOptions {
  x: number
  y: number
  containerW: number
  tileW: number
  tileH: number
  gap: number
  centered: boolean
  showTypeLabel: boolean
  showTitles: boolean
  showRatings: boolean
  coverFit: ExportCoverFit
}

function drawCoverRow(
  ctx: CanvasRenderingContext2D,
  items: readonly RecapCoverItem[],
  coversMap: Map<string, HTMLImageElement | null>,
  opts: CoverRowOptions,
  palette: ExportPalette,
): void {
  const totalRowW = items.length * opts.tileW + (items.length - 1) * opts.gap
  const startX = opts.centered ? opts.x + (opts.containerW - totalRowW) / 2 : opts.x

  items.forEach((item, i) => {
    const tx = startX + i * (opts.tileW + opts.gap)
    drawCoverTile(
      ctx,
      { x: tx, y: opts.y, w: opts.tileW, h: opts.tileH },
      coversMap.get(item.id),
      {
        title: item.title,
        badge: opts.showRatings && item.rating != null ? String(Math.round(item.rating)) : undefined,
        typeLabel: opts.showTypeLabel ? item.typeLabel : null,
        seed: item.id,
        fit: opts.coverFit,
      },
      palette,
    )

    if (opts.showTitles) {
      ctx.font = `500 13px ${FONT_SANS}`
      ctx.fillStyle = palette.fg
      ctx.textAlign = "left"
      ctx.textBaseline = "top"
      ctx.fillText(truncateText(ctx, item.title, opts.tileW), tx, opts.y + opts.tileH + 6)
    }
  })
}

function drawRecapHeader(
  ctx: CanvasRenderingContext2D,
  data: RecapData,
  ix: number,
  y: number,
  iw: number,
  isStory: boolean,
  palette: ExportPalette,
): number {
  ctx.font = `600 13px ${FONT_SANS}`
  ctx.fillStyle = palette.primary
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.fillText(data.kicker, ix, y)

  ctx.font = `600 ${isStory ? 66 : 56}px ${FONT_DISPLAY}`
  ctx.fillStyle = palette.fg
  ctx.fillText(truncateText(ctx, data.periodLabel, iw - 230), ix, y + 26)

  drawInkStamp(ctx, ix + iw - 98, y + (isStory ? 56 : 48), data.stamp, palette)

  const ruleY = y + (isStory ? 132 : 112)
  ctx.fillStyle = palette.borderStrong
  ctx.fillRect(ix, ruleY, iw, 2)
  ctx.fillStyle = palette.border
  ctx.fillRect(ix, ruleY + 6, iw, 1.5)
  return ruleY + (isStory ? 34 : 26)
}

function drawRecapLedger(
  ctx: CanvasRenderingContext2D,
  items: readonly RecapLedgerItem[],
  ix: number,
  y: number,
  iw: number,
  isStory: boolean,
  palette: ExportPalette,
): number {
  if (items.length === 0) {
    const nextY = y + 12
    ctx.fillStyle = palette.border
    ctx.fillRect(ix, nextY, iw, 1.5)
    return nextY + (isStory ? 38 : 26)
  }

  const cols = isStory ? 2 : Math.max(1, Math.min(4, items.length))
  const rows = isStory ? Math.ceil(items.length / 2) : 1
  const cellW = iw / cols
  const rowH = isStory ? 116 : 86

  items.forEach((item, idx) => {
    const col = idx % cols
    const row = Math.floor(idx / cols)
    const cx = ix + col * cellW
    const cy = y + row * rowH

    if (col > 0) {
      ctx.fillStyle = palette.border
      ctx.fillRect(cx, cy + 8, 1.5, rowH - 18)
    }
    if (isStory && row > 0) {
      ctx.fillStyle = palette.border
      ctx.fillRect(ix, cy - 6, iw, 1.5)
    }

    const padLeft = col > 0 ? 22 : 0
    ctx.font = `600 12px ${FONT_SANS}`
    ctx.fillStyle = palette.fgMuted
    ctx.textAlign = "left"
    ctx.textBaseline = "top"
    ctx.fillText(item.label, cx + padLeft, cy + 6)

    ctx.font = `600 ${isStory ? 44 : 36}px ${FONT_DISPLAY}`
    ctx.fillStyle = palette.fg
    ctx.fillText(truncateText(ctx, item.value, cellW - padLeft - 14), cx + padLeft, cy + (isStory ? 28 : 24))

    if (item.sub) {
      ctx.font = `500 14px ${FONT_SANS}`
      ctx.fillStyle = palette.fgMuted
      ctx.fillText(truncateText(ctx, item.sub, cellW - padLeft - 14), cx + padLeft, cy + (isStory ? 78 : 65))
    }
  })

  const dividerY = y + rows * rowH + (isStory ? 26 : 18)
  ctx.fillStyle = palette.border
  ctx.fillRect(ix, dividerY, iw, 1.5)
  return dividerY + (isStory ? 38 : 26)
}

function drawRecapCovers(
  ctx: CanvasRenderingContext2D,
  data: RecapData,
  coversMap: Map<string, HTMLImageElement | null>,
  ix: number,
  y: number,
  iw: number,
  isStory: boolean,
  showTitles: boolean,
  showRatings: boolean,
  coverFit: ExportCoverFit,
  palette: ExportPalette,
): number {
  drawSectionHeading(ctx, data.coversHeading, ix, y, palette)
  let cy = y + (isStory ? 30 : 24)
  const showTypeLabel = data.scope === "all"
  const captionH = showTitles ? 22 : 0
  const ratio = recapCoverRatio(data.scope)

  if (data.covers.length === 0) {
    const emptyH = isStory ? 220 : 150
    roundedRectPath(ctx, ix, cy, iw, emptyH, 12)
    ctx.fillStyle = palette.muted
    ctx.fill()
    ctx.font = `500 18px ${FONT_SANS}`
    ctx.fillStyle = palette.fgMuted
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText("No items in this range yet.", ix + iw / 2, cy + emptyH / 2)
    cy += emptyH + (isStory ? 36 : 32)
  } else if (isStory && data.covers.length >= 4) {
    // Bounded 2 + 2 or 2 + 3 shelf layout in story format
    const gap = 20
    const rowGap = 18
    const maxRowH = showTitles ? 220 : 240
    const rows = [data.covers.slice(0, 2), data.covers.slice(2, 5)]

    rows.forEach((rowItems, idx) => {
      const tileW = Math.min(
        Math.round(maxRowH / ratio),
        Math.floor((iw - gap * (rowItems.length - 1)) / rowItems.length),
      )
      const tileH = Math.round(tileW * ratio)
      drawCoverRow(
        ctx,
        rowItems,
        coversMap,
        {
          x: ix,
          y: cy,
          containerW: iw,
          tileW,
          tileH,
          gap,
          centered: true,
          showTypeLabel,
          showTitles,
          showRatings,
          coverFit,
        },
        palette,
      )
      cy += tileH + captionH + (idx === 0 ? rowGap : 36)
    })
  } else if (isStory) {
    const gap = 20
    const maxTileW = ratio < 1 ? 300 : ratio === 1 ? 260 : 240
    const tileW = Math.min(
      maxTileW,
      Math.floor((iw - gap * (data.covers.length - 1)) / data.covers.length),
    )
    const tileH = Math.round(tileW * ratio)
    drawCoverRow(
      ctx,
      data.covers,
      coversMap,
      {
        x: ix,
        y: cy,
        containerW: iw,
        tileW,
        tileH,
        gap,
        centered: true,
        showTypeLabel,
        showTitles,
        showRatings,
        coverFit,
      },
      palette,
    )
    cy += tileH + captionH + 40
  } else {
    const gap = 18
    const maxItems = ratio < 1 ? 3 : 5
    const items = data.covers.slice(0, maxItems)
    const tileW = (iw - gap * (maxItems - 1)) / maxItems
    const tileH = Math.min(240, Math.round(tileW * ratio))
    drawCoverRow(
      ctx,
      items,
      coversMap,
      {
        x: ix,
        y: cy,
        containerW: iw,
        tileW,
        tileH,
        gap,
        centered: false,
        showTypeLabel,
        showTitles,
        showRatings,
        coverFit,
      },
      palette,
    )
    cy += tileH + captionH + 30
  }

  ctx.fillStyle = palette.border
  ctx.fillRect(ix, cy, iw, 1.5)
  return cy + (isStory ? 38 : 26)
}

function drawRecapDetails(
  ctx: CanvasRenderingContext2D,
  data: RecapData,
  ix: number,
  y: number,
  iw: number,
  bottomLimit: number,
  isStory: boolean,
  palette: ExportPalette,
): void {
  if (isStory) {
    let cy = y
    if (data.scope === "all" && data.breakdown.length > 0) {
      drawSectionHeading(ctx, "MEDIA BREAKDOWN", ix, cy, palette)
      cy += 28 + drawBreakdownBar(ctx, ix, cy + 28, iw, data.breakdown, palette) + 34
    }

    if (data.facts.length > 0) {
      drawSectionHeading(ctx, data.scope === "all" ? "NOTES" : "TASTE NOTES", ix, cy, palette)
      cy += 28
      drawFactRows(ctx, ix, cy, iw, 48, data.facts, palette)
      cy += data.facts.length * 48 + 34
    }

    const availHistH = bottomLimit - cy - 42
    if (availHistH >= 96) {
      drawSectionHeading(ctx, "RATING DISTRIBUTION", ix, cy, palette)
      drawRatingHistogram(ctx, { x: ix, y: cy + 32, w: iw, h: Math.min(210, availHistH) }, data.histogram, palette)
    }
    return
  }

  const colGap = 44
  const leftW = Math.round(iw * 0.56)
  const rightX = ix + leftW + colGap
  const rightW = iw - leftW - colGap
  let ly = y

  if (data.scope === "all" && data.breakdown.length > 0) {
    drawSectionHeading(ctx, "MEDIA BREAKDOWN", ix, ly, palette)
    ly += 24 + drawBreakdownBar(ctx, ix, ly + 24, leftW, data.breakdown, palette) + 20
  }

  if (data.facts.length > 0) {
    if (data.scope !== "all") {
      drawSectionHeading(ctx, "TASTE NOTES", ix, ly, palette)
      ly += 24
    }
    drawFactRows(ctx, ix, ly, leftW, 38, data.facts, palette)
  }

  drawSectionHeading(ctx, "RATING DISTRIBUTION", rightX, y, palette)
  const histAvail = Math.max(96, bottomLimit - (y + 28) - 18)
  drawRatingHistogram(ctx, { x: rightX, y: y + 28, w: rightW, h: Math.min(168, histAvail) }, data.histogram, palette)
}

function drawRecapFooter(
  ctx: CanvasRenderingContext2D,
  footer: string,
  card: Rect,
  ix: number,
  iw: number,
  isStory: boolean,
  theme: ExportTheme,
  palette: ExportPalette,
): void {
  const footerLineY = card.y + card.h - (isStory ? 92 : 68)
  ctx.fillStyle = palette.border
  ctx.fillRect(ix, footerLineY, iw, 1.5)

  const bandH = card.y + card.h - footerLineY
  const dudeSize = isStory ? 48 : 32
  drawBlueDude(ctx, ix, footerLineY + (bandH - dudeSize) / 2, dudeSize, theme)

  ctx.font = `500 ${isStory ? 18 : 15}px ${FONT_SANS}`
  ctx.fillStyle = palette.fgMuted
  ctx.textAlign = "right"
  ctx.textBaseline = "middle"
  ctx.fillText(truncateText(ctx, footer, iw - dudeSize - 24), ix + iw, footerLineY + bandH / 2)
}

export function renderRecapCanvas(
  canvas: HTMLCanvasElement,
  data: RecapData,
  coversMap: Map<string, HTMLImageElement | null>,
  options: RenderRecapOptions,
): void {
  const isStory = options.aspect === "story"
  const W = 1080
  const H = isStory ? 1920 : 1080
  canvas.width = W
  canvas.height = H

  const ctx = canvas.getContext("2d")
  if (!ctx) return

  const palette = EXPORT_PALETTES[options.theme]
  drawPaperBackground(ctx, W, H, palette, options.theme)

  const outerPad = isStory ? 60 : 52
  const card: Rect = { x: outerPad, y: outerPad, w: W - outerPad * 2, h: H - outerPad * 2 }
  drawLibraryCardFrame(ctx, card, palette)

  const innerPadX = isStory ? 56 : 52
  const ix = card.x + innerPadX
  const iw = card.w - innerPadX * 2
  const bottomLimit = card.y + card.h - (isStory ? 104 : 74)

  const showTitles = options.showTitles ?? true
  const showRatings = options.showRatings ?? true
  const coverFit = options.coverFit ?? "cover"

  let y = card.y + (isStory ? 64 : 48)
  y = drawRecapHeader(ctx, data, ix, y, iw, isStory, palette)
  y = drawRecapLedger(ctx, data.ledger, ix, y, iw, isStory, palette)
  y = drawRecapCovers(ctx, data, coversMap, ix, y, iw, isStory, showTitles, showRatings, coverFit, palette)
  drawRecapDetails(ctx, data, ix, y, iw, bottomLimit, isStory, palette)
  drawRecapFooter(ctx, data.footer, card, ix, iw, isStory, options.theme, palette)
}
