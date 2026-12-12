import { useId, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import type { MusicResult, MusicTrackResult } from "@/types/search"
import type { Log } from "@/types/mainTypes"
import type { ExpandableChildrenProps } from "@/components/media-view/ExpandableChildren"
import { ResultTile } from "@/components/search/ResultTile"
import { ResultRow } from "@/components/search/ResultRow"
import { findLogForResult, isResultLogged } from "@/lib/utils"
import { SEARCH_QUERY_OPTIONS } from "@/lib/searchQuery"
import { fetchAlbumTracksQueryOptions } from "@/queryOptions/fetchAlbumTracksQueryOptions"

interface AlbumItemProps {
  album: MusicResult
  view: "list" | "grid"
  logs: Log[]
  entryCount?: number
  onLog: (item: MusicResult) => void
  onMore: (track: MusicTrackResult, album: MusicResult) => void
}

export function AlbumItem({ album, view, logs, entryCount = 0, onLog, onMore }: AlbumItemProps) {
  const [expanded, setExpanded] = useState(false)
  const tracksId = useId()

  const isAlbumLogged = isResultLogged(logs, album)

  // A MusicBrainz album result's id is its release group
  const releaseGroupId = album.source === "musicbrainz" ? album.sourceId || undefined : undefined

  const {
    data: tracksData,
    isLoading: tracksLoading,
    error: tracksError,
    refetch: refetchTracks,
  } = useQuery({
    ...fetchAlbumTracksQueryOptions({ artist: album.creator ?? undefined, album: album.title, releaseGroupId }),
    ...SEARCH_QUERY_OPTIONS,
    enabled: expanded,
  })

  const tracks = tracksData?.tracks ?? []

  const expand: Omit<ExpandableChildrenProps, "variant"> = {
    expanded,
    onToggle: () => setExpanded((prev) => !prev),
    controlsId: tracksId,
    tileLabel: "Tracks",
    rowNoun: "tracks",
    showPosition: true,
    isLoading: tracksLoading,
    errorMessage: tracksError ? "Failed to load tracks." : null,
    onRetry: () => {
      void refetchTracks()
    },
    emptyMessage: !tracksLoading && !tracksError && tracks.length === 0 ? "No tracklist found for this album" : null,
    items: tracks.map((track, idx) => {
      const trackLog = findLogForResult(logs, track)
      const isTrackLogged = Boolean(trackLog || track.myLog || track.inLibrary)
      const rating = trackLog?.rating ?? track.myLog?.rating ?? null
      const position =
        ((track.details as Record<string, unknown> | undefined)?.trackNumber as number | undefined) ??
        (track as { position?: number }).position ??
        idx + 1
      return {
        id: track.sourceId,
        title: track.title,
        position,
        rating,
        isLogged: isTrackLogged,
        onAction: () => onMore(track, album),
      }
    }),
  }

  if (view === "grid") {
    return (
      <ResultTile
        result={album}
        kind="music"
        isLogged={isAlbumLogged}
        entryCount={entryCount}
        onLog={() => onLog(album)}
        expand={expand}
      />
    )
  }

  return (
    <ResultRow
      result={album}
      kind="music"
      isLogged={isAlbumLogged}
      entryCount={entryCount}
      onLog={() => onLog(album)}
      expand={expand}
    />
  )
}
