/**
 * Collection Poster / Collage data builder and Canvas 2D renderer.
 *
 * Builds an ordered Topster-style cover grid (auto, 3x3, 4x4, or 5x5) inside the
 * shared Library Checkout Card frame. Canvas width is fixed at 1080px and height
 * scales dynamically from the visible row count and optional title captions.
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
  roundedRectPath,
  truncateText,
  type ExportCoverFit,
  type ExportPalette,
  type ExportTheme,
  type Rect,
} from "@/lib/exportCanvas"
import type { CollectionDetail } from "@/types/mainTypes"

export type PosterGridMode = "auto" | "3x3" | "4x4" | "5x5"

export interface CollectionPosterOptions {
  theme: ExportTheme
  grid: PosterGridMode
  showTitles: boolean
  showRatings: boolean
  showRanks: boolean
  coverFit?: ExportCoverFit
}

export interface CollectionPosterItem {
  id: string
  title: string
  imageUrl: string | null
  rating: number | null
  rank: number
  typeLabel?: string
}

export interface CollectionPosterData {
  title: string
  description: string | null
  ranked: boolean
  totalCount: number
  items: CollectionPosterItem[]
  footer: string
}

export interface PosterGridDimensions {
  cols: number
  rows: number
  maxItems: number
}

export function resolvePosterGrid(mode: PosterGridMode, itemCount: number): PosterGridDimensions {
  switch (mode) {
    case "3x3":
      return { cols: 3, rows: 3, maxItems: 9 }
    case "4x4":
      return { cols: 4, rows: 4, maxItems: 16 }
    case "5x5":
      return { cols: 5, rows: 5, maxItems: 25 }
    case "auto": {
      if (itemCount <= 1) return { cols: 1, rows: 1, maxItems: 1 }
      if (itemCount <= 4) return { cols: 2, rows: Math.ceil(itemCount / 2), maxItems: 4 }
      if (itemCount <= 9) return { cols: 3, rows: Math.ceil(itemCount / 3), maxItems: 9 }
      if (itemCount <= 16) return { cols: 4, rows: Math.ceil(itemCount / 4), maxItems: 16 }
      return { cols: 5, rows: Math.min(5, Math.ceil(itemCount / 5)), maxItems: 25 }
    }
  }
}

export function buildCollectionPosterData(
  collection: CollectionDetail,
  username?: string | null,
): CollectionPosterData {
  const items: CollectionPosterItem[] = collection.items.map((item, index) => ({
    id: item.log.media.id,
    title: item.log.media.title,
    imageUrl: item.log.media.imageUrl ?? null,
    rating: item.log.rating ?? null,
    rank: index + 1,
    typeLabel: item.log.media.mediaType?.name,
  }))

  const totalCount = items.length
  const countText = `${totalCount} ${totalCount === 1 ? "item" : "items"}`
  const cleanUser = username?.trim() ? username.trim().replace(/^@/, "") : ""
  const footer = cleanUser ? `@${cleanUser} · ${countText}` : countText

  return {
    title: collection.name,
    description: collection.description?.trim() ? collection.description.trim() : null,
    ranked: collection.ranked,
    totalCount,
    items,
    footer,
  }
}

const CANVAS_W = 1080
const MIN_CANVAS_H = 1080
const OUTER_PAD = 52
const INNER_PAD_X = 52
const CARD_TOP_PAD = 48
const FOOTER_BAND_H = 68
const OVERFLOW_NOTE_H = 38
const GRID_BOTTOM_PAD = 24
const TILE_ASPECT = 1.42

function headerHeight(hasDescription: boolean): number {
  return hasDescription ? 156 : 132
}

function computeGridMetrics(
  iw: number,
  cols: number,
  visibleCount: number,
  showTitles: boolean,
): {
  tileW: number
  tileH: number
  colGap: number
  rowGap: number
  captionH: number
  actualRows: number
  gridH: number
} {
  const colGap = cols === 1 ? 0 : cols <= 2 ? 28 : cols === 3 ? 24 : cols === 4 ? 18 : 14
  const rowGap = cols <= 2 ? 24 : cols === 3 ? 20 : cols === 4 ? 16 : 12
  const rawTileW = Math.floor((iw - colGap * (cols - 1)) / cols)
  const tileW = cols === 1 ? Math.min(320, rawTileW) : rawTileW
  const tileH = Math.round(tileW * TILE_ASPECT)
  const captionH = showTitles ? 30 : 0
  const actualRows = Math.max(1, Math.ceil(visibleCount / cols))
  const gridH =
    visibleCount === 0
      ? 220
      : actualRows * (tileH + captionH) + Math.max(0, actualRows - 1) * rowGap

  return { tileW, tileH, colGap, rowGap, captionH, actualRows, gridH }
}

function drawPosterHeader(
  ctx: CanvasRenderingContext2D,
  data: CollectionPosterData,
  ix: number,
  y: number,
  iw: number,
  palette: ExportPalette,
): number {
  const kicker = data.ranked ? "COLLECTION · RANKED" : "COLLECTION"
  ctx.font = `600 13px ${FONT_SANS}`
  ctx.fillStyle = palette.primary
  ctx.textAlign = "left"
  ctx.textBaseline = "top"
  ctx.fillText(kicker, ix, y)

  ctx.font = `600 54px ${FONT_DISPLAY}`
  ctx.fillStyle = palette.fg
  ctx.fillText(truncateText(ctx, data.title, iw - 230), ix, y + 24)

  if (data.description) {
    ctx.font = `400 18px ${FONT_SANS}`
    ctx.fillStyle = palette.fgMuted
    ctx.fillText(truncateText(ctx, data.description, iw - 230), ix, y + 90)
  }

  const stampMain = `${data.totalCount} ${data.totalCount === 1 ? "ITEM" : "ITEMS"}`
  drawInkStamp(
    ctx,
    ix + iw - 98,
    y + (data.description ? 56 : 46),
    {
      top: "COLLECTION",
      main: stampMain,
      bottom: data.ranked ? "RANKED" : "CURATED",
    },
    palette,
  )

  const ruleY = y + (data.description ? 124 : 102)
  ctx.fillStyle = palette.borderStrong
  ctx.fillRect(ix, ruleY, iw, 2)
  ctx.fillStyle = palette.border
  ctx.fillRect(ix, ruleY + 6, iw, 1.5)

  return y + headerHeight(Boolean(data.description))
}

function drawRankPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rank: number,
  palette: ExportPalette,
): void {
  const label = `#${rank}`
  ctx.save()
  ctx.font = `700 13px ${FONT_SANS}`
  const pillW = Math.max(30, ctx.measureText(label).width + 14)
  const pillH = 24
  roundedRectPath(ctx, x, y, pillW, pillH, 999)
  ctx.fillStyle = rank <= 3 ? palette.primary : "rgba(29, 25, 22, 0.84)"
  ctx.fill()
  ctx.fillStyle = "#f4efe6"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  ctx.fillText(label, x + pillW / 2, y + pillH / 2 + 0.5)
  ctx.restore()
}

function drawPosterGrid(
  ctx: CanvasRenderingContext2D,
  visible: readonly CollectionPosterItem[],
  coversMap: Map<string, HTMLImageElement | null>,
  ix: number,
  y: number,
  iw: number,
  cols: number,
  metrics: ReturnType<typeof computeGridMetrics>,
  options: CollectionPosterOptions,
  palette: ExportPalette,
  overflowCount: number,
): number {
  const { tileW, tileH, colGap, rowGap, captionH } = metrics

  if (visible.length === 0) {
    roundedRectPath(ctx, ix, y, iw, metrics.gridH, 12)
    ctx.fillStyle = palette.muted
    ctx.fill()
    ctx.font = `500 18px ${FONT_SANS}`
    ctx.fillStyle = palette.fgMuted
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText("No items in this collection yet.", ix + iw / 2, y + metrics.gridH / 2)
    return y + metrics.gridH
  }

  const fullRowW = cols * tileW + (cols - 1) * colGap
  const gridStartX = ix + (iw - fullRowW) / 2

  for (let i = 0; i < visible.length; i++) {
    const item = visible[i]
    const row = Math.floor(i / cols)
    const col = i % cols
    const tx = gridStartX + col * (tileW + colGap)
    const ty = y + row * (tileH + captionH + rowGap)

    drawCoverTile(
      ctx,
      { x: tx, y: ty, w: tileW, h: tileH },
      coversMap.get(item.id),
      {
        title: item.title,
        badge: options.showRatings && item.rating != null ? String(Math.round(item.rating)) : undefined,
        typeLabel: item.typeLabel,
        seed: item.id,
        fit: options.coverFit ?? "cover",
      },
      palette,
    )

    if (options.showRanks) {
      drawRankPill(ctx, tx + 8, ty + 8, item.rank, palette)
    }

    if (options.showTitles) {
      ctx.font = `500 ${cols >= 5 ? 12 : 14}px ${FONT_SANS}`
      ctx.fillStyle = palette.fg
      ctx.textAlign = "left"
      ctx.textBaseline = "top"
      ctx.fillText(truncateText(ctx, item.title, tileW), tx, ty + tileH + 8)
    }
  }

  let nextY = y + metrics.gridH

  if (overflowCount > 0) {
    ctx.font = `500 15px ${FONT_SANS}`
    ctx.fillStyle = palette.fgMuted
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(`+${overflowCount} more in collection`, ix + iw / 2, nextY + OVERFLOW_NOTE_H / 2 + 4)
    nextY += OVERFLOW_NOTE_H
  }

  return nextY
}

function drawPosterFooter(
  ctx: CanvasRenderingContext2D,
  footer: string,
  card: Rect,
  ix: number,
  iw: number,
  theme: ExportTheme,
  palette: ExportPalette,
): void {
  const footerLineY = card.y + card.h - FOOTER_BAND_H
  ctx.fillStyle = palette.border
  ctx.fillRect(ix, footerLineY, iw, 1.5)

  const bandH = card.y + card.h - footerLineY
  const dudeSize = 32
  drawBlueDude(ctx, ix, footerLineY + (bandH - dudeSize) / 2, dudeSize, theme)

  ctx.font = `500 15px ${FONT_SANS}`
  ctx.fillStyle = palette.fgMuted
  ctx.textAlign = "right"
  ctx.textBaseline = "middle"
  ctx.fillText(truncateText(ctx, footer, iw - dudeSize - 24), ix + iw, footerLineY + bandH / 2)
}

export function renderCollectionPosterCanvas(
  canvas: HTMLCanvasElement,
  data: CollectionPosterData,
  coversMap: Map<string, HTMLImageElement | null>,
  options: CollectionPosterOptions,
): void {
  const { cols, maxItems } = resolvePosterGrid(options.grid, data.items.length)
  const visible = data.items.slice(0, maxItems)
  const overflowCount = Math.max(0, data.totalCount - visible.length)

  const cardW = CANVAS_W - OUTER_PAD * 2
  const iw = cardW - INNER_PAD_X * 2
  const hHeader = headerHeight(Boolean(data.description))
  const metrics = computeGridMetrics(iw, cols, visible.length, options.showTitles)
  const overflowH = overflowCount > 0 ? OVERFLOW_NOTE_H : 0

  const requiredCardH =
    CARD_TOP_PAD + hHeader + metrics.gridH + overflowH + GRID_BOTTOM_PAD + FOOTER_BAND_H
  const H = Math.max(MIN_CANVAS_H, requiredCardH + OUTER_PAD * 2)

  canvas.width = CANVAS_W
  canvas.height = H

  const ctx = canvas.getContext("2d")
  if (!ctx) return

  const palette = EXPORT_PALETTES[options.theme]
  drawPaperBackground(ctx, CANVAS_W, H, palette, options.theme)

  const card: Rect = { x: OUTER_PAD, y: OUTER_PAD, w: cardW, h: H - OUTER_PAD * 2 }
  drawLibraryCardFrame(ctx, card, palette)

  const ix = card.x + INNER_PAD_X
  let y = card.y + CARD_TOP_PAD
  y = drawPosterHeader(ctx, data, ix, y, iw, palette)

  // Vertically center the grid slightly when the canvas hits MIN_CANVAS_H with extra space
  const contentEndY = card.y + card.h - FOOTER_BAND_H - GRID_BOTTOM_PAD
  const spare = Math.max(0, contentEndY - (y + metrics.gridH + overflowH))
  const gridY = y + Math.round(spare / 2)

  drawPosterGrid(
    ctx,
    visible,
    coversMap,
    ix,
    gridY,
    iw,
    cols,
    metrics,
    options,
    palette,
    overflowCount,
  )

  drawPosterFooter(ctx, data.footer, card, ix, iw, options.theme, palette)
}
