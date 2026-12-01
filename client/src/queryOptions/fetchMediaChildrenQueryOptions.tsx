import { getMediaChildren } from "@/api/media"
import type { Log, Media } from "@/types/mainTypes"
import type { UseQueryOptions } from "@tanstack/react-query"

export type MediaChild = Media & { log: Log | null }

/** Key shared by every item's children (tracks, seasons): invalidate it to refetch them all. */
export const mediaChildrenBaseKey = ["mediaChildren"] as const

export const fetchMediaChildrenQueryOptions = (mediaId: string): UseQueryOptions<MediaChild[], Error> => ({
    queryKey: [...mediaChildrenBaseKey, mediaId],
    queryFn: () => getMediaChildren(mediaId),
})
