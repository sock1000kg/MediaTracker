import { queryOptions } from "@tanstack/react-query"
import { getAlbumTracks } from "@/api/search"

export type AlbumTracksParams = Parameters<typeof getAlbumTracks>[0]

/** Key shared by every album's tracklist: invalidate it to refetch them all. */
export const albumTracksBaseKey = ["albumTracks"] as const

export const fetchAlbumTracksQueryOptions = (params: AlbumTracksParams) =>
  queryOptions({ queryKey: [...albumTracksBaseKey, params], queryFn: () => getAlbumTracks(params) })
