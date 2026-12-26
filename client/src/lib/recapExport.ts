/**
 * Pure Stats Recap data builder and Library Checkout Card Canvas 2D renderer.
 *
 * Supports All-Media Summary (cross-media totals, named media breakdown, pace,
 * completion, top pick per shelf) and Per-Type cards (type-specific ledger,
 * top 3 creators, top 3 categories, optional top 3 tags, music album/track filter)
 * in Square (1080x1080) and Story (1080x1920) formats.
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
  type ExportPalette,
  type ExportTheme,
  type Rect,
  type StampLines,
} from "@/lib/exportCanvas"
import {
  byType,
  dateOf,
  filterByType,
  mostActiveMonth,
  perMonth,
  ratingHistogram,
  summary,
  topCategories,
  topCreators,
  topTags,
  type MonthBucket,
  type RatingBucket,
  type StatLog,
  type StatsRange,
} from "@/lib/stats"
import { formatMinutes, typeLabel } from "@/lib/statsView"
import {
  computeAnimeStats,
  computeBookStats,
  computeMovieStats,
  computeTvStats,
  computeTypeStatsFor,
} from "@/lib/typeStats"

export interface RecapLedgerItem {
  label: string
  value: string
  sub?: string
}

export interface RecapCoverItem {
  id: string
  title: string
  imageUrl?: string | null
  rating: number | null
  typeLabel: string
}

export interface RecapBreakdownSegment {
  label: string
  count: number
  pct: number
}

export interface RecapFactRow {
  label: string
  value: string
}

export interface RecapData {
  scope: string
  kicker: string
  periodLabel: string
  footer: string
  stamp: StampLines
  ledger: RecapLedgerItem[]
  coversHeading: string
  covers: RecapCoverItem[]
  breakdown: RecapBreakdownSegment[]
  facts: RecapFactRow[]
  histogram: RatingBucket[]
  unratedCount: number
  totalCount: number
}

export type MusicSubtypeFilter = "all" | "album" | "track"

export interface RenderRecapOptions {
  theme: ExportTheme
  aspect: ExportAspect
  showTitles?: boolean
  showRatings?: boolean
}

export function formatPeriodLabel(range: StatsRange): string {
  switch (range.mode) {
    case "year":
      return `${range.year} in Review`
    case "month":
      return new Date(range.year, range.month - 1, 1).toLocaleDateString("en-GB", {
        month: "long",
        year: "numeric",
      })
    case "last12":
      return "Last 12 Months"
    case "all":
      return "All-Time Review"
  }
}

export function formatAvgPace(logs: StatLog[], range: StatsRange): string | null {
  if (range.mode === "month") return null
  const months = perMonth(logs, range)
  const activeMonths = months.filter((m) => m.total > 0).length
  if (activeMonths < 2) return null
  const avg = logs.length / activeMonths
  const formatted = avg < 10 && !Number.isInteger(avg) ? avg.toFixed(1) : String(Math.round(avg))
  return `${formatted} items / mo`
}

function creatorLabelForType(scope: string, count: number): string {
  const plural = count > 1
  switch (scope.trim().toLowerCase()) {
    case "book":
    case "books":
    case "manga":
      return plural ? "Top Authors" : "Top Author"
    case "movie":
    case "movies":
      return plural ? "Top Directors" : "Top Director"
    case "anime":
      return plural ? "Top Studios" : "Top Studio"
    case "music":
      return plural ? "Top Artists" : "Top Artist"
    case "game":
    case "games":
      return plural ? "Top Developers" : "Top Developer"
    case "boardgame":
    case "board game":
    case "boardgames":
      return plural ? "Top Designers" : "Top Designer"
    default:
      return plural ? "Top Creators" : "Top Creator"
  }
}

function compareByRatingThenDate(a: StatLog, b: StatLog): number {
  const ra = typeof a.rating === "number" && Number.isFinite(a.rating) ? a.rating : -1
  const rb = typeof b.rating === "number" && Number.isFinite(b.rating) ? b.rating : -1
  if (rb !== ra) return rb - ra
  const da = dateOf(a)?.getTime() ?? 0
  const db = dateOf(b)?.getTime() ?? 0
  if (db !== da) return db - da
  return a.media.title.localeCompare(b.media.title, undefined, { sensitivity: "base" })
}

function shortMonthLabel(label: string): string {
  return label.split(" ")[0] ?? label
}

function completedOnly(logs: StatLog[]): StatLog[] {
  return logs.filter((l) => (l.status ?? "").trim().toLowerCase() === "completed")
}

function buildBreakdown(logs: StatLog[]): RecapBreakdownSegment[] {
  const types = byType(logs)
  const total = logs.length
  if (total === 0) return []

  return types.map((t) => ({
    label: typeLabel(t.type),
    count: t.count,
    pct: (t.count / total) * 100,
  }))
}

function formatHoursRounded(minutes: number): string {
  const hours = Math.round(minutes / 60)
  if (hours <= 0) return `${Math.round(minutes)}m`
  return `${hours.toLocaleString()}h`
}

function buildAllLedger(
  logs: StatLog[],
  peak: MonthBucket | null,
  sum: ReturnType<typeof summary>,
): RecapLedgerItem[] {
  const completed = completedOnly(logs)
  const items: RecapLedgerItem[] = []

  const movieStats = computeMovieStats(filterByType(completed, "movie"))
  const tvStats = computeTvStats(filterByType(completed, "tv"))
  const totalWatchMinutes = (movieStats.minutesWatched ?? 0) + (tvStats.minutesWatched ?? 0)
  if (totalWatchMinutes > 0) {
    items.push({ label: "WATCHED", value: formatHoursRounded(totalWatchMinutes), sub: "movies & TV" })
  }

  const bookStats = computeBookStats(filterByType(completed, "book"))
  if (bookStats.pagesRead !== null && bookStats.pagesRead > 0) {
    items.push({
      label: "PAGES READ",
      value: bookStats.pagesRead.toLocaleString(),
      sub: `${bookStats.completed} ${bookStats.completed === 1 ? "book" : "books"}`,
    })
  }

  const gameLogs = filterByType(logs, "game")
  if (gameLogs.length > 0) {
    const completedGames = completedOnly(gameLogs).length
    items.push({
      label: "GAMES",
      value: String(gameLogs.length),
      sub: completedGames > 0 ? `${completedGames} finished` : "logged",
    })
  }

  if (peak) {
    items.push({ label: "BUSIEST MONTH", value: shortMonthLabel(peak.label), sub: `${peak.total} ${peak.total === 1 ? "log" : "logs"}` })
  }

  if (items.length < 4) {
    const tvEps = tvStats.episodes ?? 0
    const animeEps = computeAnimeStats(filterByType(completed, "anime")).episodesWatched ?? 0
    const totalEps = tvEps + animeEps
    if (totalEps > 0) {
      items.push({
        label: "EPISODES",
        value: totalEps.toLocaleString(),
        sub: tvEps > 0 && animeEps > 0 ? "TV & anime" : tvEps > 0 ? "TV" : "anime",
      })
    }
  }

  if (items.length < 4 && sum.byStatus.completed > 0) {
    items.push({
      label: "COMPLETED",
      value: sum.byStatus.completed.toLocaleString(),
      sub: sum.completionRate !== null ? `${Math.round(sum.completionRate * 100)}% rate` : undefined,
    })
  }
  if (items.length < 4 && sum.rated > 0) {
    items.push({
      label: "RATED",
      value: sum.rated.toLocaleString(),
      sub: sum.avgRating !== null ? `avg ${Math.round(sum.avgRating)}` : undefined,
    })
  }

  return items.slice(0, 4)
}

function buildTypeLedger(
  scope: string,
  typedLogs: StatLog[],
  peak: MonthBucket | null,
  sum: ReturnType<typeof summary>,
): RecapLedgerItem[] {
  const completed = completedOnly(typedLogs)
  const stats = computeTypeStatsFor(scope, completed)
  const items: RecapLedgerItem[] = []

  switch (stats.statType) {
    case "book":
      if (stats.pagesRead !== null) items.push({ label: "PAGES READ", value: stats.pagesRead.toLocaleString() })
      if (stats.avgPages !== null) items.push({ label: "AVG PAGES", value: Math.round(stats.avgPages).toLocaleString(), sub: "per book" })
      items.push({ label: "COMPLETED", value: stats.completed.toLocaleString() })
      break
    case "movie":
      if (stats.minutesWatched !== null) items.push({ label: "HOURS WATCHED", value: formatHoursRounded(stats.minutesWatched) })
      if (stats.avgRuntime !== null) items.push({ label: "AVG RUNTIME", value: formatMinutes(stats.avgRuntime) ?? "–" })
      items.push({ label: "COMPLETED", value: stats.completed.toLocaleString() })
      break
    case "tv":
      if (stats.shows > 0 || stats.seasons > 0) {
        items.push({
          label: stats.shows > 0 ? "SHOWS" : "SEASONS",
          value: (stats.shows > 0 ? stats.shows : stats.seasons).toLocaleString(),
          sub: stats.shows > 0 && stats.seasons > 0 ? `${stats.seasons} seasons` : undefined,
        })
      }
      if (stats.episodes !== null && stats.episodes > 0) items.push({ label: "EPISODES", value: stats.episodes.toLocaleString() })
      if (stats.minutesWatched !== null) items.push({ label: "HOURS WATCHED", value: formatHoursRounded(stats.minutesWatched) })
      break
    case "anime":
      if (stats.episodesWatched !== null) items.push({ label: "EPISODES", value: stats.episodesWatched.toLocaleString() })
      if (stats.minutesWatched !== null) items.push({ label: "HOURS WATCHED", value: formatHoursRounded(stats.minutesWatched) })
      items.push({ label: "COMPLETED", value: stats.completed.toLocaleString() })
      break
    case "manga":
      if (stats.chaptersRead !== null) items.push({ label: "CHAPTERS", value: stats.chaptersRead.toLocaleString() })
      if (stats.volumesRead !== null) items.push({ label: "VOLUMES", value: stats.volumesRead.toLocaleString() })
      items.push({ label: "COMPLETED", value: stats.completed.toLocaleString() })
      break
    case "game":
      items.push({ label: "COMPLETED", value: stats.completed.toLocaleString() })
      if (stats.estimatedHours !== null && stats.coverage.withData > 0) {
        const avgHours = stats.estimatedHours / stats.coverage.withData
        items.push({ label: "AVG PLAYTIME", value: `${Math.round(avgHours)}h`, sub: "RAWG est." })
      }
      if (sum.rated > 0) items.push({ label: "RATED", value: sum.rated.toLocaleString(), sub: sum.avgRating !== null ? `avg ${Math.round(sum.avgRating)}` : undefined })
      break
    case "music":
      if (stats.albums > 0) items.push({ label: "ALBUMS", value: stats.albums.toLocaleString() })
      if (stats.tracks > 0) items.push({ label: "TRACKS", value: stats.tracks.toLocaleString() })
      if (items.length < 3) items.push({ label: "COMPLETED", value: stats.completed.toLocaleString() })
      break
    case "generic":
      items.push({ label: "COMPLETED", value: stats.completed.toLocaleString() })
      if (sum.rated > 0) items.push({ label: "RATED", value: sum.rated.toLocaleString(), sub: sum.avgRating !== null ? `avg ${Math.round(sum.avgRating)}` : undefined })
      if (sum.completionRate !== null) items.push({ label: "COMPLETION", value: `${Math.round(sum.completionRate * 100)}%` })
      break
  }

  if (peak) {
    items.push({ label: "BUSIEST MONTH", value: shortMonthLabel(peak.label), sub: `${peak.total} ${peak.total === 1 ? "log" : "logs"}` })
  }

  return items.slice(0, 4)
}

function toCoverItem(log: StatLog): RecapCoverItem {
  return {
    id: log.media.id || log.id,
    title: log.media.title,
    imageUrl: log.media.imageUrl ?? null,
    rating: typeof log.rating === "number" && Number.isFinite(log.rating) ? log.rating : null,
    typeLabel: typeLabel(log.media.mediaType?.name?.trim() || "Unknown"),
  }
}

export function buildRecapData(
  logs: StatLog[],
  range: StatsRange,
  scope: string,
  username?: string | null,
  musicSubtype: MusicSubtypeFilter = "all",
): RecapData {
  const isAll = scope === "all"
  const isMusic = scope.trim().toLowerCase() === "music"
  let scopedLogs = isAll ? logs : filterByType(logs, scope)
  if (isMusic && musicSubtype !== "all") {
    scopedLogs = scopedLogs.filter((l) => {
      const sub = (l.media.subtype ?? "").toLowerCase()
      return musicSubtype === "track" ? sub === "track" : sub !== "track"
    })
  }
  const sum = summary(scopedLogs)
  const hist = ratingHistogram(scopedLogs)
  const peak = mostActiveMonth(perMonth(scopedLogs, range))
  const periodLabel = formatPeriodLabel(range)
  const cleanUser = username?.trim() ? username.trim().replace(/^@/, "") : ""
  const footer = cleanUser ? `@${cleanUser} · ${periodLabel}` : periodLabel

  const stampBottom =
    sum.avgRating !== null
      ? `AVG ${Math.round(sum.avgRating)} / 100`
      : sum.completionRate !== null
        ? `${Math.round(sum.completionRate * 100)}% DONE`
        : "IN REVIEW"

  const avgPace = formatAvgPace(scopedLogs, range)

  if (isAll) {
    const types = byType(scopedLogs)
    const covers: RecapCoverItem[] = []
    for (const t of types) {
      if (covers.length >= 5) break
      const best = filterByType(scopedLogs, t.type).sort(compareByRatingThenDate)[0]
      if (best) covers.push(toCoverItem(best))
    }

    const facts: RecapFactRow[] = []
    if (avgPace) {
      facts.push({ label: "Avg Pace", value: avgPace })
    }
    if (sum.completionRate !== null) {
      facts.push({ label: "Completion", value: `${Math.round(sum.completionRate * 100)}% finished` })
    }
    if (sum.rated > 0) {
      facts.push({ label: "Rated", value: `${sum.rated} of ${sum.logged}` })
    }

    return {
      scope: "all",
      kicker: "READING ROOM SLIP · ALL MEDIA",
      periodLabel,
      footer,
      stamp: {
        top: "CATALOGED",
        main: `${sum.logged} ${sum.logged === 1 ? "ITEM" : "ITEMS"}`,
        bottom: stampBottom,
      },
      ledger: buildAllLedger(scopedLogs, peak, sum),
      coversHeading: "TOP PICK PER SHELF",
      covers,
      breakdown: buildBreakdown(scopedLogs),
      facts,
      histogram: hist.buckets,
      unratedCount: hist.unrated,
      totalCount: sum.logged,
    }
  }

  const label = typeLabel(scope)
  const covers = [...scopedLogs].sort(compareByRatingThenDate).slice(0, 5).map(toCoverItem)
  const facts: RecapFactRow[] = []

  const creators = topCreators(scopedLogs, 3, 1)
  if (creators.length > 0) {
    facts.push({
      label: creatorLabelForType(scope, creators.length),
      value: creators
        .map((c) => (c.count > 1 ? `${c.name} (${c.count})` : c.name))
        .join(" · "),
    })
  }

  const cats = topCategories(scopedLogs, 3)
  if (cats.length > 0) {
    facts.push({
      label: cats.length > 1 ? "Top Categories" : "Top Category",
      value: cats.map((c) => c.name).join(" · "),
    })
  }

  const tags = topTags(scopedLogs, 3)
  if (tags.length > 0) {
    facts.push({
      label: tags.length > 1 ? "Top Tags" : "Top Tag",
      value: tags.map((t) => `#${t.name}`).join(" · "),
    })
  }

  if (avgPace && facts.length < 4) {
    facts.push({ label: "Avg Pace", value: avgPace })
  }
  if (sum.completionRate !== null && facts.length < 4) {
    facts.push({ label: "Completion", value: `${Math.round(sum.completionRate * 100)}% finished` })
  }
  if (sum.rated > 0 && facts.length < 4) {
    facts.push({ label: "Rated", value: `${sum.rated} of ${sum.logged}` })
  }

  const kickerSuffix =
    isMusic && musicSubtype === "album"
      ? " · ALBUMS"
      : isMusic && musicSubtype === "track"
        ? " · TRACKS"
        : ""

  return {
    scope,
    kicker: `READING ROOM SLIP · ${label.toUpperCase()}${kickerSuffix}`,
    periodLabel,
    footer,
    stamp: {
      top: label.toUpperCase(),
      main: `${sum.logged} LOGGED`,
      bottom: stampBottom,
    },
    ledger: buildTypeLedger(scope, scopedLogs, peak, sum),
    coversHeading: "TOP PICKS",
    covers,
    breakdown: [],
    facts,
    histogram: hist.buckets,
    unratedCount: hist.unrated,
    totalCount: sum.logged,
  }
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
  palette: ExportPalette,
): number {
  drawSectionHeading(ctx, data.coversHeading, ix, y, palette)
  let cy = y + (isStory ? 30 : 24)
  const showTypeLabel = data.scope === "all"
  const captionH = showTitles ? 22 : 0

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
      const tileW = Math.min(Math.round(maxRowH / 1.4), Math.floor((iw - gap * (rowItems.length - 1)) / rowItems.length))
      const tileH = Math.round(tileW * 1.4)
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
        },
        palette,
      )
      cy += tileH + captionH + (idx === 0 ? rowGap : 36)
    })
  } else if (isStory) {
    const gap = 20
    const tileW = Math.min(240, Math.floor((iw - gap * (data.covers.length - 1)) / data.covers.length))
    const tileH = Math.round(tileW * 1.4)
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
      },
      palette,
    )
    cy += tileH + captionH + 40
  } else {
    const gap = 18
    const items = data.covers.slice(0, 5)
    const tileW = (iw - gap * (items.length - 1)) / 5
    const tileH = Math.round(tileW * 1.42)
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

  let y = card.y + (isStory ? 64 : 48)
  y = drawRecapHeader(ctx, data, ix, y, iw, isStory, palette)
  y = drawRecapLedger(ctx, data.ledger, ix, y, iw, isStory, palette)
  y = drawRecapCovers(ctx, data, coversMap, ix, y, iw, isStory, showTitles, showRatings, palette)
  drawRecapDetails(ctx, data, ix, y, iw, bottomLimit, isStory, palette)
  drawRecapFooter(ctx, data.footer, card, ix, iw, isStory, options.theme, palette)
}
