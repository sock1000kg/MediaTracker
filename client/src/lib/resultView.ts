// Pure helpers for search result rows and tiles. No React.
import type { AnimeResult, BoardGameResult, BookResult, GameResult, MediaResult, MovieResult, MusicResult, TvResult } from "@/types/search"
import { animeMetaParts } from "@/lib/animeFormat"
import { movieMetaParts } from "@/lib/movieFormat"
import { gameMetaParts } from "@/lib/gameFormat"
import { boardGameMetaParts } from "@/lib/boardGameFormat"
import { tvMetaParts } from "@/lib/tvFormat"
import { releaseTypeLabel } from "@/lib/musicFormat"
import { providerLinks } from "@/lib/providerLinks"
import { capitalise, coverTokenFromKey, type CoverAspect } from "@/lib/mediaView"

export type ResultKind = "book" | "music" | "anime" | "manga" | "movie" | "game" | "tv" | "boardgame"
export type SearchResult = BookResult | MusicResult | AnimeResult | MovieResult | GameResult | TvResult | BoardGameResult

/** Detail parts after the kind label: book publisher/pages, music Album/Track, or the provider formatter's parts. */
export function resultDetailParts(kind: ResultKind, result: SearchResult): string[] {
  switch (kind) {
    case "book": {
      const d = (result as BookResult).details
      const parts: string[] = []
      if (d?.publisher) parts.push(`Publisher: ${d.publisher}`)
      if (d?.pageCount) parts.push(`${d.pageCount} pages`)
      return parts
    }
    case "music": {
      const m = result as MusicResult
      const releaseType = releaseTypeLabel(m.details)
      if (releaseType) return [releaseType]
      const k = m.subtype
      return k === "album" || k === "track" ? [capitalise(k)] : []
    }
    case "anime":
    case "manga": {
      const d = (result as AnimeResult).details
      return animeMetaParts(d, result.source, kind)
    }
    case "movie": {
      const d = (result as MovieResult).details
      return movieMetaParts(d)
    }
    case "game": {
      const d = (result as GameResult).details
      return gameMetaParts(d)
    }
    case "tv": {
      return tvMetaParts(result, result.year, (result as TvResult).subtype)
    }
    case "boardgame": {
      const d = (result as BoardGameResult).details
      return boardGameMetaParts(d)
    }
  }
}

export function resultKindLabel(kind: ResultKind): string {
  if (kind === "boardgame") return "Board game"
  return capitalise(kind)
}

export function resultProviderLabel(kind: ResultKind, source?: string): string {
  switch (kind) {
    case "book":
      if (source === "openlibrary") return "View on Open Library"
      if (source === "google_books") return "View on Google Books"
      return "View source"
    case "music":
      return "View on MusicBrainz"
    case "anime":
    case "manga":
      if (source === "mal") return "View on MyAnimeList"
      return "View on AniList"
    case "movie":
    case "tv":
      return "View on TMDB"
    case "game": return "View on RAWG"
    case "boardgame": return "View on BoardGameGeek"
  }
}

export function resultAspect(kind: ResultKind): CoverAspect {
  if (kind === "music" || kind === "boardgame") return "square"
  if (kind === "game") return "wide"
  return "portrait"
}

export function resultCoverKey(r: Pick<MediaResult, "source" | "sourceId">): string {
  return `${r.source}:${r.sourceId}`
}

export function resultCoverToken(r: Pick<MediaResult, "source" | "sourceId">): number {
  return coverTokenFromKey(resultCoverKey(r))
}

export function resultCategories(r: SearchResult): string[] {
  if (Array.isArray(r.genres) && r.genres.length > 0) return r.genres
  const c = (r.details as { categories?: string[] | null } | undefined)?.categories
  return Array.isArray(c) ? c : []
}

export function resultOriginalTitle(r: SearchResult): string | null {
  if (r.originalTitle) return r.originalTitle
  const o = (r.details as { originalTitle?: string | null } | undefined)?.originalTitle
  return o ? o : null
}

export function tmdbIdOf(r: SearchResult): number | null {
  const ext = r.externalIds?.find((e) => e.provider === "tmdb")?.id
  if (ext) {
    const n = Number(ext)
    if (Number.isFinite(n)) return n
  }
  const details = (r.details ?? {}) as Record<string, unknown>
  if (typeof details.tmdbId === "number" && Number.isFinite(details.tmdbId)) return details.tmdbId
  if (r.sourceId?.startsWith("tv:")) {
    const m = r.sourceId.match(/^tv:(\d+)/)
    if (m) return Number(m[1])
  }
  return null
}

export function resultUrl(r: SearchResult): string | null {
  const details = (r.details ?? {}) as Record<string, unknown>
  if (typeof details.url === "string") return details.url
  const position = (r as { position?: number }).position
  const linkDetails = r.subtype === "season" && position != null && details.seasonNumber == null
    ? { ...details, seasonNumber: position }
    : details
  return providerLinks({
    title: r.title,
    creator: r.creator,
    provider: "source" in r ? (r.source as string | undefined) : undefined,
    providerId: r.sourceId,
    details: linkDetails,
    subtype: r.subtype,
    mediaType: r.mediaType,
    externalIds: r.externalIds?.map((e) => ({ provider: e.provider, externalId: e.id })),
  })[0]?.href ?? null
}

/** "Logged", or "Logged (3)" once a log has more than one entry. */
export function loggedLabel(entryCount: number): string {
  return entryCount > 1 ? `Logged (${entryCount})` : "Logged"
}

/**
 * Formats the matched edition subtitle when a provider (e.g. Open Library) matched a query
 * against a localized edition whose title differs from the canonical Work title.
 * Returns e.g. "Matched edition: The Plague (English)" or "Matched edition: The Plague", or null.
 */
export function matchedEditionLabel(result: Pick<MediaResult, "title" | "edition">): string | null {
  const edTitle = result.edition?.title?.trim()
  if (!edTitle || edTitle === result.title.trim()) return null
  const lang = result.edition?.language?.trim()
  return lang ? `Matched edition: ${edTitle} (${lang})` : `Matched edition: ${edTitle}`
}
