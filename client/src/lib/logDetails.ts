import type { Media } from "@/types/mainTypes"
import { newestEntry, sumPlaytimeMinutes, type EntryLike } from "@/lib/logEntries"
import type { AnimeResult } from "@/types/search"
import { formatRuntime, movieMetaParts } from "@/lib/movieFormat"
import { formatGamePlatforms, formatMetacritic, formatRawgScore } from "@/lib/gameFormat"
import { formatAnimeScore } from "@/lib/animeFormat"
import { boardGameMetaParts } from "@/lib/boardGameFormat"
import { releaseTypeLabel } from "@/lib/musicFormat"
import { num, str, strList } from "@/lib/coerce"

// Never shown as raw "key: value" text
const ALWAYS_HIDDEN = new Set([
  "url", "categories", "subtype", "imdbId", "originalTitle", "showTitle",
  "watchedEpisodes", "readChapters", "readVolumes", "album", "albumSourceId",
  "syncedAt", "syncCheckedAt", "purgedAt", "refreshedAt"
])

type Meta = Record<string, unknown>
interface Branch { parts: string[]; used: Set<string> }
interface EntryProgress {
  progressEpisodes?: number | null
  progressChapters?: number | null
  progressVolumes?: number | null
  playtimeMinutes?: number | null
  progress?: unknown
}

function formatPlayedText(minutes: number): string {
  if (minutes < 60) return `${Math.round(minutes)} min played`
  return `${Math.round((minutes / 60) * 10) / 10}h played`
}

const compact = (parts: (string | null)[]): string[] => parts.filter((p): p is string => !!p)

function formatCountOrProgress(
  progress: number | null | undefined,
  total: number | null | undefined,
  unit: string,
  singularUnit = unit
): string | null {
  const hasTotal = total != null && total > 0
  const hasProgress = progress != null && progress > 0
  if (hasProgress && hasTotal && progress < total) return `${progress}/${total} ${unit}`
  if (hasProgress && (!hasTotal || progress > total)) {
    return `${progress} ${progress === 1 ? singularUnit : unit}`
  }
  if (hasTotal) return `${total} ${total === 1 ? singularUnit : unit}`
  return null
}

function bookBranch(meta: Meta): Branch {
  const used = new Set<string>()
  const pages = num(meta.pageCount)
  const publisher = str(meta.publisher)
  if (pages != null) used.add("pageCount") // recognised, even if 0 prints nothing
  if (publisher) used.add("publisher")
  return {
    parts: compact([pages != null && pages > 0 ? `${pages} pages` : null, publisher ? `Publisher: ${publisher}` : null]),
    used,
  }
}

function animeBranch(
  meta: Meta,
  subtype: "anime" | "manga",
  source?: string,
  entryProgress?: EntryProgress | null
): Branch {
  const cleanEpisodes = num(meta.episodeCount ?? meta["episodes"])
  const cleanChapters = num(meta.chapterCount ?? meta["chapters"])
  const cleanVolumes = num(meta.volumeCount ?? meta["volumes"])
  const durationSec = num(meta.durationSec)
  const epMinutes = durationSec && durationSec > 0 ? Math.round(durationSec / 60) : num(meta["episodeMinutes"])

  const clean: AnimeResult["details"] = {
    format: str(meta.format),
    episodeCount: cleanEpisodes,
    chapterCount: cleanChapters,
    volumeCount: cleanVolumes,
    score: num(meta.score),
    scoreScale: meta.scoreScale === "anilist" || meta.scoreScale === "mal" || meta.scoreScale === "anilist_100" || meta.scoreScale === "mal_10" ? (str(meta.scoreScale) as "anilist" | "mal" | "anilist_100" | "mal_10") : undefined,
  }
  const used = new Set<string>()
  if (clean.format) used.add("format")
  if (clean.score != null) used.add("score")
  if (meta.scoreScale != null) used.add("scoreScale")
  if (meta["idMal"] != null) used.add("idMal")
  if (subtype === "anime" && clean.episodeCount != null) {
    used.add("episodes")
    used.add("episodeCount")
  }
  if (subtype === "anime") {
    if (epMinutes != null) used.add("episodeMinutes")
    if (durationSec != null) used.add("durationSec")
  }
  if (subtype === "manga" && clean.chapterCount != null) {
    used.add("chapters")
    used.add("chapterCount")
  }
  if (subtype === "manga" && clean.volumeCount != null) {
    used.add("volumes")
    used.add("volumeCount")
  }

  const parts: string[] = []
  if (clean.format) parts.push(clean.format)
  if (subtype === "anime") {
    const rawProg = entryProgress?.progress as Record<string, unknown> | null | undefined
    const watched = num(entryProgress?.progressEpisodes ?? rawProg?.watchedEpisodes ?? meta["watchedEpisodes"])
    const eps = formatCountOrProgress(watched, clean.episodeCount, "eps", "ep")
    if (eps) parts.push(eps)
    if (epMinutes != null && epMinutes > 0) parts.push(`${epMinutes} min/ep`)
  } else {
    const rawProg = entryProgress?.progress as Record<string, unknown> | null | undefined
    const readCh = num(entryProgress?.progressChapters ?? rawProg?.readChapters ?? meta["readChapters"])
    const readVol = num(entryProgress?.progressVolumes ?? rawProg?.readVolumes ?? meta["readVolumes"])
    const ch = formatCountOrProgress(readCh, clean.chapterCount, "ch")
    const vol = formatCountOrProgress(readVol, clean.volumeCount, "vol")
    const both = [ch, vol].filter(Boolean).join(" · ")
    if (both) parts.push(both)
  }
  const scale = clean.scoreScale === "anilist" || clean.scoreScale === "anilist_100" ? "anilist" : (clean.scoreScale === "mal" || clean.scoreScale === "mal_10" ? "mal" : undefined)
  const score = formatAnimeScore(clean.score, scale, source)
  if (score != null) parts.push(score)

  return { parts, used }
}

function movieBranch(meta: Meta): Branch {
  const durSec = num(meta.durationSec)
  const runtimeMin = durSec && durSec > 0 ? (durSec > 300 ? Math.round(durSec / 60) : durSec) : num(meta["runtime"])
  const cleanLang = str(meta.language ?? meta["originalLanguage"])
  const cleanScore = num(meta.score)

  const runtime = formatRuntime(runtimeMin)
  const used = new Set<string>()
  if (runtimeMin != null) used.add("runtime")
  if (durSec != null) used.add("durationSec")
  if (cleanLang) {
    used.add("language")
    used.add("originalLanguage")
  }
  if (cleanScore != null) used.add("score")
  if (meta.scoreScale != null) used.add("scoreScale")
  return {
    parts: compact([
      runtime,
      ...movieMetaParts({
        language: str(meta.language),
        originalLanguage: str(meta["originalLanguage"]),
        score: cleanScore,
      }),
    ]),
    used,
  }
}

function gameBranch(meta: Meta, actualMinutes?: number | null): Branch {
  const platforms = formatGamePlatforms(strList(meta.platforms))
  const metacritic = formatMetacritic(num(meta.metacritic))
  const scoreNum = num(meta.score)
  const rawg = metacritic ? null : formatRawgScore(scoreNum)
  const playtime = num(meta.avgPlaytimeHours ?? meta["playtimeHours"])
  const publishers = strList(meta.publishers) ?? []
  const used = new Set<string>()
  if (platforms) used.add("platforms")
  if (meta.metacritic != null) used.add("metacritic")
  if (scoreNum != null) used.add("score")
  if (meta.scoreScale != null) used.add("scoreScale")
  if (publishers.length) used.add("publishers")
  if (playtime != null) {
    used.add("playtimeHours")
    used.add("avgPlaytimeHours")
  }
  const playtimePart =
    actualMinutes != null && actualMinutes > 0
      ? formatPlayedText(actualMinutes)
      : playtime != null && playtime > 0
        ? `~${playtime} h playtime`
        : null
  return {
    parts: compact([
      platforms,
      metacritic ?? rawg,
      playtimePart,
      publishers.length ? `${publishers.length > 1 ? "Publishers" : "Publisher"}: ${publishers.join(", ")}` : null,
    ]),
    used,
  }
}

function tvBranch(meta: Meta, position?: number | null, isSeason?: boolean): Branch {
  const used = new Set<string>([
    "tmdbId", "firstAirDate", "airDate", "originCountry", "originalLanguage",
    "networks", "genres", "status", "creator", "showTitle", "country", "airingStatus",
    "language", "score", "scoreScale", "durationSec",
  ])
  if (isSeason || meta.subtype === "season") {
    if (meta.seasonNumber != null) used.add("seasonNumber")
    if (meta.episodeCount != null) used.add("episodeCount")
    const sNum = position ?? num(meta.seasonNumber)
    const sNumText = sNum != null ? `Season ${sNum}` : null
    const epCount = num(meta.episodeCount)
    const ep = epCount != null && epCount > 0 ? `${epCount} ${epCount === 1 ? "episode" : "episodes"}` : null
    const seasonText = [sNumText, ep].filter(Boolean).join(" · ")
    return {
      parts: seasonText ? [seasonText] : [],
      used,
    }
  }

  if (meta.seasonCount != null) used.add("seasonCount")
  if (meta.episodeCount != null) used.add("episodeCount")
  const sCount = num(meta.seasonCount)
  const epCount = num(meta.episodeCount)
  const durationSec = num(meta.durationSec)
  const epMinutes = durationSec != null && durationSec > 0 ? Math.round(durationSec / 60) : null

  const parts = compact([
    sCount != null && sCount > 0 ? `${sCount} ${sCount === 1 ? "season" : "seasons"}` : null,
    epCount != null && epCount > 0 ? `${epCount} ${epCount === 1 ? "ep" : "eps"}` : null,
    epMinutes != null && epMinutes > 0 ? `${epMinutes} min/ep` : null,
    ...movieMetaParts({
      language: str(meta.language),
      originalLanguage: str(meta["originalLanguage"]),
      score: num(meta.score),
    }),
  ])
  return { parts, used }
}

function trackBranch(meta: Meta, position?: number | null): Branch {
  const used = new Set<string>(["album", "albumSourceId", "url", "subtype", "categories"])
  const trackNum = position ?? num(meta.trackNumber)
  const durationSec = num(meta.durationSec)
  if (trackNum != null) {
    used.add("trackNumber")
    used.add("position")
  }
  if (durationSec != null) used.add("durationSec")

  const trackPart = trackNum != null ? `Track ${trackNum}` : "Track"
  let timePart: string | null = null
  if (durationSec != null && durationSec > 0) {
    const total = Math.round(durationSec)
    const m = Math.floor(total / 60)
    const s = total % 60
    timePart = `${m}:${s < 10 ? "0" : ""}${s}`
  }

  const parts = [trackPart, timePart].filter(Boolean).join(" · ")
  return {
    parts: parts ? [parts] : ["Track"],
    used,
  }
}

function boardgameBranch(meta: Meta, actualMinutes?: number | null): Branch {
  const used = new Set<string>()
  const minPlayers = num(meta.minPlayers)
  const maxPlayers = num(meta.maxPlayers)
  const playingTime = num(meta.playTimeMin ?? meta["playingTime"])
  const minPlayTime = num(meta.minPlayTimeMin ?? meta["minPlayTime"])
  const maxPlayTime = num(meta.maxPlayTimeMin ?? meta["maxPlayTime"])
  const bggRating = num(meta.score ?? meta["bggRating"])

  if (meta.minPlayers !== undefined) used.add("minPlayers")
  if (meta.maxPlayers !== undefined) used.add("maxPlayers")
  if (meta.playTimeMin !== undefined || meta["playingTime"] !== undefined) {
    used.add("playingTime")
    used.add("playTimeMin")
  }
  if (meta.minPlayTimeMin !== undefined || meta["minPlayTime"] !== undefined) {
    used.add("minPlayTime")
    used.add("minPlayTimeMin")
  }
  if (meta.maxPlayTimeMin !== undefined || meta["maxPlayTime"] !== undefined) {
    used.add("maxPlayTime")
    used.add("maxPlayTimeMin")
  }
  if (meta.score !== undefined || meta["bggRating"] !== undefined) {
    used.add("bggRating")
    used.add("score")
  }
  if (meta.scoreScale !== undefined) used.add("scoreScale")

  const hasActual = actualMinutes != null && actualMinutes > 0
  const parts = boardGameMetaParts({
    minPlayers,
    maxPlayers,
    playingTime: hasActual ? null : playingTime,
    minPlayTime: hasActual ? null : minPlayTime,
    maxPlayTime: hasActual ? null : maxPlayTime,
    bggRating,
  })
  if (hasActual) {
    const ratingIdx = bggRating != null ? parts.findIndex((p) => p.startsWith("BGG ")) : -1
    const played = formatPlayedText(actualMinutes)
    if (ratingIdx >= 0) {
      parts.splice(ratingIdx, 0, played)
    } else {
      parts.push(played)
    }
  }
  return { parts, used }
}

function branchFor(
  meta: Meta,
  subtype?: string | null,
  source?: string,
  entryProgress?: EntryProgress | null,
  position?: number | null,
  actualMinutes?: number | null
): Branch {
  switch (subtype) {
    case "album": return { parts: [releaseTypeLabel(meta) ?? "Album"], used: new Set(["format", "formatTags"]) }
    case "track": return trackBranch(meta, position)
    case "anime":
    case "manga": return animeBranch(meta, subtype, source, entryProgress)
    case "movie": return movieBranch(meta)
    case "tv":
    case "show": return tvBranch(meta, position, false)
    case "season": return tvBranch(meta, position, true)
    case "game": return gameBranch(meta, actualMinutes)
    case "boardgame": return boardgameBranch(meta, actualMinutes)
    default: return bookBranch(meta)
  }
}

// Only non-empty primitives (and arrays of them) are displayable
function displayValue(v: unknown): string | null {
  if (Array.isArray(v)) {
    const items = v.filter((x) => (typeof x === "string" && x.trim() !== "") || typeof x === "number" || typeof x === "boolean").map(String)
    return items.length ? items.join(", ") : null
  }
  if (typeof v === "string") return v.trim() ? v : null
  if (typeof v === "number" || typeof v === "boolean") return String(v)
  return null
}

/**
 * Human-readable details parts for a Logs card (join with " • "). Keys that were formatted are hidden; on custom
 * media every other key shows as "key: value" (empty values and objects are skipped). Never throws.
 */
export function formatLogDetails(
  media: (Pick<Media, "details"> & {
    provider?: string | null
    source?: string | null
    subtype?: string | null
    mediaType?: { name?: string | null } | string | null
    position?: number | null
  }) | null | undefined,
  log?: { entries?: Array<EntryLike & EntryProgress> | null } | null
): string[] {
  try {
    const raw = media?.details
    const meta = (raw && typeof raw === "object" && !Array.isArray(raw)) ? (raw as Meta) : ({} as Meta)
    const mediaTypeName = typeof media?.mediaType === "string"
      ? media.mediaType.toLowerCase()
      : media?.mediaType?.name?.toLowerCase()

    const effectiveSubtype = media?.subtype
      ?? (typeof meta.subtype === "string" ? meta.subtype : null)
      ?? mediaTypeName

    const effectiveMeta: Meta = effectiveSubtype ? { ...meta, subtype: effectiveSubtype } : meta
    if (Object.keys(effectiveMeta).length === 0) return []
    // Progress is per entry: the log shows the newest entry's; playtime sums across all entries
    const newest = newestEntry(log?.entries)
    const actualMinutes = sumPlaytimeMinutes(log?.entries)
    const { parts, used } = branchFor(effectiveMeta, effectiveSubtype, media?.provider ?? undefined, newest, media?.position, actualMinutes)
    const out = [...parts]
    // Leftover "key: value" text is only for custom media
    if (media?.provider) return out
    for (const [key, value] of Object.entries(meta)) {
      if (ALWAYS_HIDDEN.has(key) || used.has(key)) continue
      const shown = displayValue(value)
      if (shown) out.push(`${key}: ${shown}`)
    }
    return out
  } catch {
    return []
  }
}
