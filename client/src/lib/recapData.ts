/**
 * Pure Stats Recap data types and aggregation builder.
 *
 * Supports All-Media Summary (cross-media totals, named media breakdown, pace,
 * completion, top pick per shelf) and Per-Type cards (type-specific ledger,
 * top 3 creators, top 3 categories, optional top 3 tags, music album/track filter).
 */
import type { StampLines } from "@/lib/exportCanvas"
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
