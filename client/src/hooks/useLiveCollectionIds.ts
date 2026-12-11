import { useQuery } from "@tanstack/react-query"
import type { Log } from "@/types/mainTypes"
import { fetchLogsQueryOptions } from "@/queryOptions/fetchLogsQueryOptions"

/**
 * The log's collection ids as they currently stand in the `["logs"]` cache, falling back to the
 * passed log when that cache (or the log in it) isn't there. `enabled: false` means it never
 * fetches: it only re-renders when another part of the app updates the cache.
 */
export function useLiveCollectionIds(log: Log | null | undefined): string[] {
  const { data: logs } = useQuery({ ...fetchLogsQueryOptions(), enabled: false })
  if (log && logs) {
    const cached = logs.find((l) => l.id === log.id)
    if (cached) return cached.collectionIds ?? []
  }
  return log?.collectionIds ?? []
}
