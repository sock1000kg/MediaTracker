import { useState, useMemo, useCallback } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import type { Log, Media } from "@/types/mainTypes"
import type { MediaResult, MusicResult, TvResult, TvSeasonResult, MusicTrackResult } from "@/types/search"
import { createMediaAndLog } from "@/api/media"
import { LogJournalDialog, type JournalSave } from "@/components/logs/LogJournalDialog"
import { initialEntryOfResult, journalMediaOfResult } from "@/lib/journalDraft"
import { fetchLogsQueryOptions } from "@/queryOptions/fetchLogsQueryOptions"
import { fetchMediasQueryOptions } from "@/queryOptions/fetchMediasQueryOptions"
import { fetchMediaChildrenQueryOptions } from "@/queryOptions/fetchMediaChildrenQueryOptions"
import { fetchTagsQueryOptions } from "@/queryOptions/fetchTagsQueryOptions"
import { albumTracksBaseKey, fetchAlbumTracksQueryOptions } from "@/queryOptions/fetchAlbumTracksQueryOptions"
import { fetchTvSeasonsQueryOptions } from "@/queryOptions/fetchTvSeasonsQueryOptions"

export interface MergedChildItem {
  id: string
  title: string
  position?: number | null
  log: Log | null
  unloggedMedia?: MediaResult | null
  parentMedia?: MediaResult | null
}

function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[\W_]+/g, " ").trim()
}

function resolveTmdbId(media: Media, details: Record<string, unknown>): number {
  const effectiveId = media.providerId
  const tmdbExt = media.externalIds?.find((e) => e.provider === "tmdb")?.externalId
  const tmdbId = typeof details.tmdbId === "number"
    ? (details.tmdbId as number)
    : (tmdbExt ? Number(tmdbExt) : (effectiveId?.startsWith("tv:") ? Number(effectiveId.replace("tv:", "")) : 0))
  return Number.isFinite(tmdbId) ? tmdbId : 0
}

function buildSeasonResult(media: Media, tmdbId: number, seasonNumber: number): TvSeasonResult {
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

interface UseExpandedChildrenOptions {
  log: Log
  expanded: boolean
  childrenLogs?: Log[]
}

export function useExpandedChildren({ log, expanded, childrenLogs }: UseExpandedChildrenOptions) {
  const queryClient = useQueryClient()
  const { media } = log
  const parentDetails = useMemo(() => (media.details ?? {}) as Record<string, unknown>, [media.details])

  const isMusic = media.mediaType?.name?.toLowerCase() === "music"
  const isTv = media.mediaType?.name?.toLowerCase() === "tv"
  const parentSubtype = media.subtype ?? (typeof parentDetails.subtype === "string" ? parentDetails.subtype : null)
  const isMusicAlbum = parentSubtype === "album" || (isMusic && parentSubtype !== "track")
  const isTvShow = parentSubtype === "show" || (isTv && parentSubtype !== "season")
  const tmdbId = useMemo(() => resolveTmdbId(media, parentDetails), [media, parentDetails])

  // Prefilled parent objects for logging unlogged children
  const parentAlbumResult: MusicResult = useMemo(() => {
    const effectiveProv = media.provider
    const effectiveId = media.providerId
    const mbid = (typeof parentDetails.mbid === "string" && (parentDetails.mbid as string).trim())
      || (effectiveId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(effectiveId) ? effectiveId : undefined)
    const mbReleaseGroupId = (typeof parentDetails.mbReleaseGroupId === "string" && (parentDetails.mbReleaseGroupId as string).trim())
      || media.externalIds?.find((e) => e.provider === "musicbrainz")?.externalId
      || undefined

    return {
      mediaType: "music",
      subtype: "album",
      title: media.title,
      creator: media.creator ?? null,
      creators: media.creators,
      year: media.year != null ? String(media.year) : null,
      description: media.description ?? null,
      source: effectiveProv ?? "musicbrainz",
      sourceId: effectiveId ?? media.id,
      imageUrl: media.imageUrl ?? null,
      details: {
        ...(media.details ?? {}),
        ...(mbid ? { mbid } : {}),
        ...(mbReleaseGroupId ? { mbReleaseGroupId } : {}),
      },
    }
  }, [media, parentDetails])

  const parentShowResult: TvResult = useMemo(() => {
    const effectiveProv = media.provider
    const effectiveId = media.providerId

    return {
      mediaType: "tv",
      subtype: "show",
      title: media.title,
      creator: media.creator ?? null,
      creators: media.creators,
      year: media.year != null ? String(media.year) : null,
      description: media.description ?? null,
      source: effectiveProv ?? "tmdb",
      sourceId: effectiveId ?? (tmdbId ? `tv:${tmdbId}` : `tv:${media.id}`),
      imageUrl: media.imageUrl ?? null,
      details: {
        tmdbId,
        ...(media.details ?? {}),
      },
    }
  }, [media, tmdbId])

  // 1. Fetch logged children from DB (if not passed as childrenLogs prop)
  const { data: fetchedChildren = [], isLoading: queryLoading } = useQuery({
    ...fetchMediaChildrenQueryOptions(media.id),
    enabled: expanded && !childrenLogs,
  })

  const dbChildren = useMemo(() => {
    if (childrenLogs) {
      return childrenLogs.map((l) => ({
        id: l.media.id,
        title: l.media.title,
        position: l.media.position ?? (typeof (l.media.details as Record<string, unknown> | undefined)?.trackNumber === "number" ? ((l.media.details as Record<string, unknown>).trackNumber as number) : (typeof (l.media.details as Record<string, unknown> | undefined)?.seasonNumber === "number" ? ((l.media.details as Record<string, unknown>).seasonNumber as number) : null)),
        log: l,
        details: (l.media.details as Record<string, unknown>) ?? null,
        providerId: l.media.providerId,
        externalIds: l.media.externalIds,
      }))
    }
    return fetchedChildren.map((c) => ({
      id: c.id,
      title: c.title,
      position: c.position ?? (typeof (c.details as Record<string, unknown> | undefined)?.trackNumber === "number" ? ((c.details as Record<string, unknown>).trackNumber as number) : (typeof (c.details as Record<string, unknown> | undefined)?.seasonNumber === "number" ? ((c.details as Record<string, unknown>).seasonNumber as number) : null)),
      log: c.log,
      details: (c.details as Record<string, unknown>) ?? null,
      providerId: c.providerId,
      externalIds: c.externalIds,
    }))
  }, [childrenLogs, fetchedChildren])

  // 2. Tracklist query for albums
  const mbReleaseGroupId = (typeof parentDetails.mbReleaseGroupId === "string" && (parentDetails.mbReleaseGroupId as string).trim())
    || media.externalIds?.find((e) => e.provider === "musicbrainz")?.externalId
    || undefined

  const effectiveProviderId = media.providerId
  const mbid = (typeof parentDetails.mbid === "string" && (parentDetails.mbid as string).trim())
    || (effectiveProviderId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(effectiveProviderId) ? effectiveProviderId : undefined)

  const {
    data: tracklistData,
    isLoading: tracklistLoading,
    isError: tracklistError,
  } = useQuery({
    ...fetchAlbumTracksQueryOptions({
      releaseGroupId: mbReleaseGroupId,
      mbid: !mbReleaseGroupId ? mbid : undefined,
      artist: media.creator ?? undefined,
      album: media.title,
    }),
    staleTime: 1000 * 60 * 60 * 24, // long staleTime
    enabled: expanded && isMusicAlbum,
  })

  // 2b. Season list for TV shows, so shows logged without a seasonCount still list their seasons
  const {
    data: tvSeasonsData,
    isLoading: tvSeasonsLoading,
    isError: tvSeasonsError,
  } = useQuery({
    ...fetchTvSeasonsQueryOptions(tmdbId),
    staleTime: 1000 * 60 * 60 * 24,
    enabled: expanded && isTvShow && tmdbId > 0,
  })

  // 3. Merging logic
  const { items, isLoading, errorNote, emptyMessage } = useMemo(() => {
    const childrenLoading = childrenLogs ? false : queryLoading

    // Music Album
    if (isMusicAlbum) {
      if (tracklistLoading || childrenLoading) {
        return { items: [], isLoading: true, errorNote: null, emptyMessage: null }
      }

      if (tracklistError || !tracklistData) {
        const loggedOnly = dbChildren.filter((c) => c.log != null)
        const note = "Couldn't load the full tracklist"
        const empty = loggedOnly.length === 0 ? "No tracks logged yet." : null
        return {
          items: loggedOnly.map((c) => ({
            id: c.id,
            title: c.title,
            position: c.position,
            log: c.log,
          })),
          isLoading: false,
          errorNote: note,
          emptyMessage: empty,
        }
      }

      const rawTracks: MusicTrackResult[] = tracklistData.tracks ?? []
      const matchedDbIds = new Set<string>()
      const merged: MergedChildItem[] = []

      for (let i = 0; i < rawTracks.length; i++) {
        const t = rawTracks[i]
        const tDetails = (t.details ?? {}) as Record<string, unknown>
        const trackPos = (typeof tDetails.trackNumber === "number" ? (tDetails.trackNumber as number) : (t as { position?: number }).position) ?? i + 1
        const trackMbRecId = (typeof tDetails.mbRecordingId === "string" && (tDetails.mbRecordingId as string).trim())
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

      const empty = merged.length === 0 ? "No tracks logged yet." : null
      return { items: merged, isLoading: false, errorNote: null, emptyMessage: empty }
    }

    // TV Show
    if (isTvShow) {
      if (childrenLoading || (tmdbId > 0 && tvSeasonsLoading)) {
        return { items: [], isLoading: true, errorNote: null, emptyMessage: null }
      }

      const tmdbSeasons = !tvSeasonsError && tvSeasonsData?.seasons ? tvSeasonsData.seasons : null
      const matchedDbIds = new Set<string>()
      const merged: MergedChildItem[] = []

      if (tmdbSeasons && tmdbSeasons.length > 0) {
        for (const s of tmdbSeasons) {
          const sDetails = (s.details ?? {}) as Record<string, unknown>
          const sPosition = (s as { position?: number }).position
          const seasonNum = typeof sDetails.seasonNumber === "number" ? (sDetails.seasonNumber as number) : sPosition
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
              title: match.title.replace(/^[^:]+:\s*/, "") || s.title.replace(/^[^:]+:\s*/, ""),
              position: seasonNum ?? match.position,
              log: match.log,
            })
          } else {
            merged.push({
              id: `unlogged-season-${s.sourceId || seasonNum}`,
              title: s.title.replace(/^[^:]+:\s*/, "") || (seasonNum != null ? `Season ${seasonNum}` : s.title),
              position: seasonNum ?? null,
              log: null,
              unloggedMedia: s,
              parentMedia: parentShowResult,
            })
          }
        }

        // Logged seasons that TMDB didn't return (specials, or a stale season list)
        for (const c of dbChildren) {
          if (!matchedDbIds.has(c.id) && c.log != null) {
            matchedDbIds.add(c.id)
            merged.push({
              id: c.id,
              title: c.title.replace(/^[^:]+:\s*/, ""),
              position: c.position,
              log: c.log,
            })
          }
        }
      } else {
        const seasonCount = typeof parentDetails.seasonCount === "number" ? (parentDetails.seasonCount as number) : 0
        if (seasonCount === 0 && dbChildren.length === 0) {
          return { items: [], isLoading: false, errorNote: null, emptyMessage: "No seasons" }
        }

        for (let s = 1; s <= seasonCount; s++) {
          const match = dbChildren.find(
            (c) => !matchedDbIds.has(c.id) && (c.position === s || (c.details as Record<string, unknown> | undefined)?.seasonNumber === s || normalizeTitle(c.title) === normalizeTitle(`Season ${s}`))
          )

          if (match) {
            matchedDbIds.add(match.id)
            merged.push({
              id: match.id,
              title: match.title.replace(/^[^:]+:\s*/, "") || `Season ${s}`,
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

        // Remaining logged seasons: specials (season 0) or seasons beyond seasonCount
        for (const c of dbChildren) {
          if (!matchedDbIds.has(c.id) && c.log != null) {
            matchedDbIds.add(c.id)
            merged.push({
              id: c.id,
              title: c.title.replace(/^[^:]+:\s*/, ""),
              position: c.position,
              log: c.log,
            })
          }
        }
      }

      const empty = merged.length === 0 ? "No seasons" : null
      return { items: merged, isLoading: false, errorNote: null, emptyMessage: empty }
    }

    // Other media types fallback
    if (childrenLoading) {
      return { items: [], isLoading: true, errorNote: null, emptyMessage: null }
    }

    const merged = dbChildren.map((c) => ({
      id: c.id,
      title: c.title,
      position: c.position,
      log: c.log,
    }))
    const empty = merged.every((c) => c.log == null)
      ? `No ${isMusic ? "tracks" : "seasons"} logged yet.`
      : null

    return { items: merged, isLoading: false, errorNote: null, emptyMessage: empty }
  }, [
    isMusicAlbum,
    isTvShow,
    isMusic,
    tracklistLoading,
    tracklistError,
    tracklistData,
    dbChildren,
    childrenLogs,
    queryLoading,
    media,
    parentAlbumResult,
    parentShowResult,
    parentDetails,
    tmdbId,
    tvSeasonsData,
    tvSeasonsLoading,
    tvSeasonsError,
  ])

  // 4. Dialog state for unlogged tracks/seasons
  const [dialogOpen, setDialogOpen] = useState(false)
  const [targetMedia, setTargetMedia] = useState<MediaResult | null>(null)
  const [targetParent, setTargetParent] = useState<MediaResult | null>(null)

  const handleEditItem = useCallback((item: MergedChildItem, onEdit: (log: Log) => void) => {
    if (item.log) {
      onEdit(item.log)
    } else if (item.unloggedMedia) {
      setTargetMedia(item.unloggedMedia)
      setTargetParent(item.parentMedia ?? null)
      setDialogOpen(true)
    }
  }, [])

  const createMutation = useMutation({
    mutationFn: ({ media: itemMedia, save, parent }: { media: MediaResult; save: JournalSave; parent?: MediaResult }) =>
      createMediaAndLog(itemMedia, save.log, parent, save.entry ?? null),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchMediasQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchMediaChildrenQueryOptions(media.id).queryKey })
      queryClient.invalidateQueries({ queryKey: albumTracksBaseKey })
      queryClient.invalidateQueries({ queryKey: fetchTagsQueryOptions().queryKey })
    },
  })

  const handleSubmit = async (save: JournalSave) => {
    if (!targetMedia) throw new Error("Target media missing")
    return createMutation.mutateAsync({ media: targetMedia, save, parent: targetParent ?? undefined })
  }

  const dialog = targetMedia ? (
    <LogJournalDialog
      open={dialogOpen}
      onOpenChange={setDialogOpen}
      media={journalMediaOfResult(targetMedia)}
      initialEntry={initialEntryOfResult(targetMedia)}
      onSave={handleSubmit}
    />
  ) : null

  return {
    items,
    isLoading,
    errorNote,
    emptyMessage,
    handleEditItem,
    dialog,
    isMusicAlbum,
    isTvShow,
  }
}
