import { useState, useMemo, useCallback } from "react"
import { useQuery } from "@tanstack/react-query"
import type { Log } from "@/types/mainTypes"
import type { MediaResult } from "@/types/search"
import { LogJournalDialog, type JournalSave } from "@/features/logs/LogJournalDialog"
import { initialEntryOfResult, journalMediaOfResult } from "@/lib/journalDraft"
import { useCreateMediaAndLogMutation } from "@/hooks/useLogMutations"
import { fetchMediaChildrenQueryOptions } from "@/queryOptions/fetchMediaChildrenQueryOptions"
import { albumTracksBaseKey, fetchAlbumTracksQueryOptions } from "@/queryOptions/fetchAlbumTracksQueryOptions"
import { fetchTvSeasonsQueryOptions } from "@/queryOptions/fetchTvSeasonsQueryOptions"
import {
  buildParentAlbumResult,
  buildParentShowResult,
  mergeAlbumTracks,
  mergeTvSeasons,
  normalizeDbChildren,
  resolveMusicBrainzIds,
  resolveTmdbId,
  type MergedChildItem,
} from "@/lib/expandedChildren"

export type { MergedChildItem } from "@/lib/expandedChildren"

interface UseExpandedChildrenOptions {
  log: Log
  expanded: boolean
  childrenLogs?: Log[]
}

export function useExpandedChildren({ log, expanded, childrenLogs }: UseExpandedChildrenOptions) {
  const { media } = log
  const parentDetails = useMemo(() => (media.details ?? {}) as Record<string, unknown>, [media.details])

  const isMusic = media.mediaType?.name?.toLowerCase() === "music"
  const isTv = media.mediaType?.name?.toLowerCase() === "tv"
  const parentSubtype = media.subtype ?? (typeof parentDetails.subtype === "string" ? parentDetails.subtype : null)
  const isMusicAlbum = parentSubtype === "album" || (isMusic && parentSubtype !== "track")
  const isTvShow = parentSubtype === "show" || (isTv && parentSubtype !== "season")

  const tmdbId = useMemo(() => resolveTmdbId(media, parentDetails), [media, parentDetails])
  const mbIds = useMemo(() => resolveMusicBrainzIds(media, parentDetails), [media, parentDetails])

  const parentAlbumResult = useMemo(
    () => buildParentAlbumResult(media, parentDetails, mbIds),
    [media, parentDetails, mbIds],
  )
  const parentShowResult = useMemo(
    () => buildParentShowResult(media, tmdbId),
    [media, tmdbId],
  )

  // 1. Fetch logged children from DB (if not passed as childrenLogs prop)
  const {
    data: fetchedChildren = [],
    isLoading: queryLoading,
    isError: childrenError,
    refetch: refetchChildren,
  } = useQuery({
    ...fetchMediaChildrenQueryOptions(media.id),
    enabled: expanded && !childrenLogs,
  })

  const dbChildren = useMemo(
    () => normalizeDbChildren(childrenLogs, fetchedChildren),
    [childrenLogs, fetchedChildren],
  )

  // 2. Tracklist query for albums
  const {
    data: tracklistData,
    isLoading: tracklistLoading,
    isError: tracklistError,
    refetch: refetchTracklist,
  } = useQuery({
    ...fetchAlbumTracksQueryOptions({
      releaseGroupId: mbIds.mbReleaseGroupId,
      mbid: !mbIds.mbReleaseGroupId ? mbIds.mbid : undefined,
      artist: media.creator ?? undefined,
      album: media.title,
    }),
    staleTime: (query) => (query.state.data?.tracks?.length ? 1000 * 60 * 60 * 24 : 0),
    enabled: expanded && isMusicAlbum,
  })

  // 2b. Season list for TV shows, so shows logged without a seasonCount still list their seasons
  const {
    data: tvSeasonsData,
    isLoading: tvSeasonsLoading,
    isError: tvSeasonsError,
    refetch: refetchTvSeasons,
  } = useQuery({
    ...fetchTvSeasonsQueryOptions(tmdbId),
    staleTime: (query) => (query.state.data?.seasons?.length ? 1000 * 60 * 60 * 24 : 0),
    enabled: expanded && isTvShow && tmdbId > 0,
  })

  // 3. Merging logic
  const { items, isLoading, errorNote, emptyMessage } = useMemo(() => {
    const childrenLoading = childrenLogs ? false : queryLoading
    const dbChildrenFailed = !childrenLogs && childrenError

    if (isMusicAlbum) {
      if (tracklistLoading || childrenLoading) {
        return { items: [], isLoading: true, errorNote: null, emptyMessage: null }
      }

      if (tracklistError || !tracklistData) {
        const loggedOnly = dbChildren.filter((c) => c.log != null)
        return {
          items: loggedOnly.map((c) => ({
            id: c.id,
            title: c.title,
            position: c.position,
            log: c.log,
          })),
          isLoading: false,
          errorNote: dbChildrenFailed ? "Couldn't load tracks" : "Couldn't load the full tracklist",
          emptyMessage: null,
        }
      }

      const merged = mergeAlbumTracks({
        dbChildren,
        tracks: tracklistData.tracks ?? [],
        parentAlbumResult,
      })
      return {
        items: merged,
        isLoading: false,
        errorNote: dbChildrenFailed ? "Couldn't load logged tracks" : null,
        emptyMessage: !dbChildrenFailed && merged.length === 0 ? "No tracks logged yet." : null,
      }
    }

    if (isTvShow) {
      if (childrenLoading || (tmdbId > 0 && tvSeasonsLoading)) {
        return { items: [], isLoading: true, errorNote: null, emptyMessage: null }
      }

      const tmdbSeasons = !tvSeasonsError && tvSeasonsData?.seasons ? tvSeasonsData.seasons : null
      const merged = mergeTvSeasons({ media, parentDetails, tmdbId, dbChildren, tmdbSeasons, parentShowResult })
      const note = tvSeasonsError
        ? "Couldn't load seasons from TMDB"
        : dbChildrenFailed
          ? "Couldn't load logged seasons"
          : null
      return {
        items: merged,
        isLoading: false,
        errorNote: note,
        emptyMessage: !note && merged.length === 0 ? "No seasons" : null,
      }
    }

    if (childrenLoading) {
      return { items: [], isLoading: true, errorNote: null, emptyMessage: null }
    }

    if (dbChildrenFailed) {
      return { items: [], isLoading: false, errorNote: "Couldn't load items", emptyMessage: null }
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
    childrenError,
    media,
    parentAlbumResult,
    parentShowResult,
    parentDetails,
    tmdbId,
    tvSeasonsData,
    tvSeasonsLoading,
    tvSeasonsError,
  ])

  const retry = useCallback(() => {
    if (!childrenLogs && childrenError) void refetchChildren()
    if (isMusicAlbum && (tracklistError || !tracklistData?.tracks?.length)) void refetchTracklist()
    if (isTvShow && tmdbId > 0 && (tvSeasonsError || !tvSeasonsData?.seasons?.length)) void refetchTvSeasons()
  }, [
    childrenLogs,
    childrenError,
    refetchChildren,
    isMusicAlbum,
    tracklistError,
    tracklistData,
    refetchTracklist,
    isTvShow,
    tmdbId,
    tvSeasonsError,
    tvSeasonsData,
    refetchTvSeasons,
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

  const createMutation = useCreateMediaAndLogMutation({ extraInvalidate: [albumTracksBaseKey] })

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
    retry,
    handleEditItem,
    dialog,
    isMusicAlbum,
    isTvShow,
  }
}
