import type { Log, Media } from "@/types/mainTypes"
import type { MediaResult, MusicResult, MusicTrackResult, TvResult, TvSeasonResult } from "@/types/search"

export interface MergedChildItem {
  id: string
  title: string
  position?: number | null
  log: Log | null
  unloggedMedia?: MediaResult | null
  parentMedia?: MediaResult | null
}

export interface DbChild {
  id: string
  title: string
  position: number | null
  log: Log | null
  details: Record<string, unknown> | null
  providerId?: string | null
  externalIds?: Media["externalIds"]
}

export interface FetchedChild {
  id: string
  title: string
  position?: number | null
  log: Log | null
  details?: unknown
  providerId?: string | null
  externalIds?: Media["externalIds"]
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[\W_]+/g, " ").trim()
}

function stripShowPrefix(title: string): string {
  return title.replace(/^[^:]+:\s*/, "")
}

function extractChildPosition(position: number | null | undefined, details: unknown): number | null {
  if (position != null) return position
  const d = details as Record<string, unknown> | undefined
  if (typeof d?.trackNumber === "number") return d.trackNumber
  if (typeof d?.seasonNumber === "number") return d.seasonNumber
  return null
}

function parseTmdbNumber(raw: string | null | undefined): number | null {
  if (!raw) return null
  const m = raw.match(/^(?:tv:)?(\d+)$/) ?? raw.match(/^tv:(\d+):s\d+$/)
  if (!m) return null
  const n = Number(m[1])
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Extracts the numeric TMDB show ID from details, externalIds, or providerId (0 if unavailable). */
export function resolveTmdbId(media: Media, details: Record<string, unknown>): number {
  if (typeof details.tmdbId === "number" && Number.isFinite(details.tmdbId) && details.tmdbId > 0) {
    return details.tmdbId
  }
  for (const ext of media.externalIds ?? []) {
    if (ext.provider === "tmdb") {
      const parsed = parseTmdbNumber(ext.externalId)
      if (parsed !== null) return parsed
    }
  }
  return parseTmdbNumber(media.providerId) ?? 0
}

export function resolveMusicBrainzIds(
  media: Media,
  details: Record<string, unknown>,
): { mbid?: string; mbReleaseGroupId?: string } {
  const effectiveId = media.providerId
  const mbid = (typeof details.mbid === "string" && details.mbid.trim())
    || (effectiveId && UUID_RE.test(effectiveId) ? effectiveId : undefined)
  const mbReleaseGroupId = (typeof details.mbReleaseGroupId === "string" && details.mbReleaseGroupId.trim())
    || media.externalIds?.find((e) => e.provider === "musicbrainz")?.externalId
    || undefined
  return { mbid, mbReleaseGroupId }
}

export function normalizeDbChildren(
  childrenLogs: Log[] | undefined,
  fetchedChildren: FetchedChild[],
): DbChild[] {
  if (childrenLogs) {
    return childrenLogs.map((l) => ({
      id: l.media.id,
      title: l.media.title,
      position: extractChildPosition(l.media.position, l.media.details),
      log: l,
      details: (l.media.details as Record<string, unknown>) ?? null,
      providerId: l.media.providerId,
      externalIds: l.media.externalIds,
    }))
  }
  return fetchedChildren.map((c) => ({
    id: c.id,
    title: c.title,
    position: extractChildPosition(c.position, c.details),
    log: c.log,
    details: (c.details as Record<string, unknown>) ?? null,
    providerId: c.providerId,
    externalIds: c.externalIds,
  }))
}

export function buildParentAlbumResult(
  media: Media,
  details: Record<string, unknown>,
  { mbid, mbReleaseGroupId }: { mbid?: string; mbReleaseGroupId?: string },
): MusicResult {
  return {
    mediaType: "music",
    subtype: "album",
    title: media.title,
    creator: media.creator ?? null,
    creators: media.creators,
    year: media.year != null ? String(media.year) : null,
    description: media.description ?? null,
    source: media.provider ?? "musicbrainz",
    sourceId: media.providerId ?? media.id,
    imageUrl: media.imageUrl ?? null,
    details: {
      ...details,
      ...(mbid ? { mbid } : {}),
      ...(mbReleaseGroupId ? { mbReleaseGroupId } : {}),
    },
  }
}

export function buildParentShowResult(media: Media, tmdbId: number): TvResult {
  return {
    mediaType: "tv",
    subtype: "show",
    title: media.title,
    creator: media.creator ?? null,
    creators: media.creators,
    year: media.year != null ? String(media.year) : null,
    description: media.description ?? null,
    source: media.provider ?? "tmdb",
    sourceId: media.providerId ?? (tmdbId ? `tv:${tmdbId}` : `tv:${media.id}`),
    imageUrl: media.imageUrl ?? null,
    details: {
      tmdbId,
      ...(media.details ?? {}),
    },
  }
}

export function buildSeasonResult(media: Media, tmdbId: number, seasonNumber: number): TvSeasonResult {
  const effectiveId = media.providerId
  const d = (media.details ?? {}) as Record<string, unknown>

  const showTitle = media.title
  const title = `${showTitle}: Season ${seasonNumber}`
  const sourceId = tmdbId ? `tv:${tmdbId}:s${seasonNumber}` : (effectiveId ? `${effectiveId}:s${seasonNumber}` : `tv:${media.id}:s${seasonNumber}`)

  return {
    mediaType: "tv",
    subtype: "season",
    title,
    creator: media.creator ?? null,
    year: media.year != null ? String(media.year) : null,
    description: "",
    source: "tmdb",
    sourceId,
    imageUrl: media.imageUrl ?? null,
    details: {
      url: tmdbId ? `https://www.themoviedb.org/tv/${tmdbId}/season/${seasonNumber}` : undefined,
      tmdbId,
      showTitle,
      seasonNumber,
      episodeCount: null,
      airDate: null,
      networks: Array.isArray(d.networks) ? (d.networks as string[]) : null,
      categories: media.genres ?? (Array.isArray(d.categories) ? (d.categories as string[]) : null),
    },
  }
}

export function mergeAlbumTracks({
  dbChildren,
  tracks,
  parentAlbumResult,
}: {
  dbChildren: DbChild[]
  tracks: MusicTrackResult[]
  parentAlbumResult: MusicResult
}): MergedChildItem[] {
  const matchedDbIds = new Set<string>()
  const merged: MergedChildItem[] = []

  for (let i = 0; i < tracks.length; i++) {
    const t = tracks[i]
    const tDetails = (t.details ?? {}) as Record<string, unknown>
    const trackPos = (typeof tDetails.trackNumber === "number" ? tDetails.trackNumber : (t as { position?: number }).position) ?? i + 1
    const trackMbRecId = (typeof tDetails.mbRecordingId === "string" && tDetails.mbRecordingId.trim())
      || (t.source === "musicbrainz" && t.sourceId && !t.sourceId.startsWith("http") && !t.sourceId.includes(":") ? t.sourceId : undefined)

    // 1. match by mbRecordingId
    let match = trackMbRecId
      ? dbChildren.find((c) => !matchedDbIds.has(c.id) && (
          c.providerId === trackMbRecId ||
          c.externalIds?.some((e) => e.provider === "musicbrainz" && e.externalId === trackMbRecId)
        ))
      : undefined

    // 2. else by position
    if (!match) {
      match = dbChildren.find((c) => !matchedDbIds.has(c.id) && (c.position === trackPos || (c.details as Record<string, unknown> | undefined)?.trackNumber === trackPos))
    }

    // 3. else by normalised title
    if (!match) {
      match = dbChildren.find((c) => !matchedDbIds.has(c.id) && normalizeTitle(c.title) === normalizeTitle(t.title))
    }

    if (match) {
      matchedDbIds.add(match.id)
      merged.push({
        id: match.id,
        title: match.title || t.title,
        position: match.position ?? trackPos,
        log: match.log,
      })
    } else {
      merged.push({
        id: `unlogged-track-${t.sourceId || i}`,
        title: t.title,
        position: trackPos,
        log: null,
        unloggedMedia: t,
        parentMedia: parentAlbumResult,
      })
    }
  }

  // Logged tracks that don't match the tracklist (bonus tracks, other editions)
  for (const c of dbChildren) {
    if (!matchedDbIds.has(c.id) && c.log != null) {
      matchedDbIds.add(c.id)
      merged.push({
        id: c.id,
        title: c.title,
        position: c.position,
        log: c.log,
      })
    }
  }

  return merged
}

export function mergeTvSeasons({
  media,
  parentDetails,
  tmdbId,
  dbChildren,
  tmdbSeasons,
  parentShowResult,
}: {
  media: Media
  parentDetails: Record<string, unknown>
  tmdbId: number
  dbChildren: DbChild[]
  tmdbSeasons: TvSeasonResult[] | null
  parentShowResult: TvResult
}): MergedChildItem[] {
  const matchedDbIds = new Set<string>()
  const merged: MergedChildItem[] = []

  if (tmdbSeasons && tmdbSeasons.length > 0) {
    for (const s of tmdbSeasons) {
      const sDetails = (s.details ?? {}) as Record<string, unknown>
      const sPosition = (s as { position?: number }).position
      const seasonNum = typeof sDetails.seasonNumber === "number" ? sDetails.seasonNumber : sPosition
      const match = dbChildren.find(
        (c) => !matchedDbIds.has(c.id) && (
          c.providerId === s.sourceId ||
          (seasonNum != null && (c.position === seasonNum || (c.details as Record<string, unknown> | undefined)?.seasonNumber === seasonNum)) ||
          normalizeTitle(c.title) === normalizeTitle(s.title)
        )
      )

      if (match) {
        matchedDbIds.add(match.id)
        merged.push({
          id: match.id,
          title: stripShowPrefix(match.title) || stripShowPrefix(s.title),
          position: seasonNum ?? match.position,
          log: match.log,
        })
      } else {
        merged.push({
          id: `unlogged-season-${s.sourceId || seasonNum}`,
          title: stripShowPrefix(s.title) || (seasonNum != null ? `Season ${seasonNum}` : s.title),
          position: seasonNum ?? null,
          log: null,
          unloggedMedia: s,
          parentMedia: parentShowResult,
        })
      }
    }
  } else {
    const seasonCount = typeof parentDetails.seasonCount === "number" ? parentDetails.seasonCount : 0
    for (let s = 1; s <= seasonCount; s++) {
      const match = dbChildren.find(
        (c) => !matchedDbIds.has(c.id) && (
          c.position === s ||
          (c.details as Record<string, unknown> | undefined)?.seasonNumber === s ||
          normalizeTitle(c.title) === normalizeTitle(`Season ${s}`)
        )
      )

      if (match) {
        matchedDbIds.add(match.id)
        merged.push({
          id: match.id,
          title: stripShowPrefix(match.title) || `Season ${s}`,
          position: s,
          log: match.log,
        })
      } else {
        merged.push({
          id: `unlogged-season-${s}`,
          title: `Season ${s}`,
          position: s,
          log: null,
          unloggedMedia: buildSeasonResult(media, tmdbId, s),
          parentMedia: parentShowResult,
        })
      }
    }
  }

  for (const c of dbChildren) {
    if (!matchedDbIds.has(c.id) && c.log != null) {
      matchedDbIds.add(c.id)
      merged.push({
        id: c.id,
        title: stripShowPrefix(c.title),
        position: c.position,
        log: c.log,
      })
    }
  }

  return merged
}
