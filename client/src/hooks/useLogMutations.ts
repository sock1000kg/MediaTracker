import { useMutation, useQuery, useQueryClient, type QueryClient, type QueryKey } from "@tanstack/react-query"
import { createLog, deleteLog, editLog, reassignLogMedia, type ReassignLogTarget } from "@/api/logs"
import { createMediaAndLog } from "@/api/media"
import { fetchLogsQueryOptions } from "@/queryOptions/fetchLogsQueryOptions"
import { fetchCollectionsQueryOptions } from "@/queryOptions/collectionQueryOptions"
import { mediaChildrenBaseKey } from "@/queryOptions/fetchMediaChildrenQueryOptions"
import { fetchTagsQueryOptions } from "@/queryOptions/fetchTagsQueryOptions"
import { lettersBaseKey } from "@/queryOptions/letterQueryOptions"
import { fetchMediasQueryOptions } from "@/queryOptions/fetchMediasQueryOptions"
import { fetchRecentActivityQueryOptions } from "@/queryOptions/activityQueryOptions"
import { isCompletingParent, watchChildCompletion } from "@/lib/childCompletionWatcher"
import type { Log, Media } from "@/types/mainTypes"
import type { MediaResult } from "@/types/search"
import type { JournalSave } from "@/features/logs/LogJournalDialog"

/** Every cache a log write can make stale: logs, collections, children, tags and letters. */
export function invalidateLogCaches(
  queryClient: QueryClient,
  opts?: { includeMedias?: boolean; extraInvalidate?: QueryKey[] }
): void {
  queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
  queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
  queryClient.invalidateQueries({ queryKey: ["collection"] })
  queryClient.invalidateQueries({ queryKey: mediaChildrenBaseKey })
  queryClient.invalidateQueries({ queryKey: fetchTagsQueryOptions().queryKey })
  queryClient.invalidateQueries({ queryKey: lettersBaseKey })
  queryClient.invalidateQueries({ queryKey: fetchRecentActivityQueryOptions().queryKey })
  if (opts?.includeMedias) {
    queryClient.invalidateQueries({ queryKey: fetchMediasQueryOptions().queryKey })
  }
  for (const key of opts?.extraInvalidate ?? []) {
    queryClient.invalidateQueries({ queryKey: key })
  }
}

function handleLogMutationSuccess(
  queryClient: QueryClient,
  opts: {
    media: { subtype?: string | null; details?: unknown }
    nextStatus?: string | null
    prevStatus?: string | null
    includeMedias?: boolean
    extraInvalidate?: QueryKey[]
    onSuccess?: () => void
  }
): void {
  invalidateLogCaches(queryClient, {
    includeMedias: opts.includeMedias,
    extraInvalidate: opts.extraInvalidate,
  })
  if (isCompletingParent(opts.media, opts.nextStatus, opts.prevStatus)) {
    watchChildCompletion(() =>
      invalidateLogCaches(queryClient, {
        includeMedias: true,
        extraInvalidate: opts.extraInvalidate,
      })
    )
  }
  opts.onSuccess?.()
}

export function useCreateLogMutation(opts?: { onSuccess?: () => void }) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ media, save }: { media: Media; save: JournalSave }) =>
      createLog({ media, ...save.log }, save.entry ?? null),
    onSuccess: (_data, { media, save }) =>
      handleLogMutationSuccess(queryClient, {
        media,
        nextStatus: save.log.status,
        onSuccess: opts?.onSuccess,
      }),
  })
}

export function useEditLogMutation(opts?: { extraInvalidate?: QueryKey[]; onSuccess?: () => void }) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ log, save }: { log: Log; save: JournalSave }) =>
      editLog({ id: log.id, ...save.log }, save.entries),
    onSuccess: (_data, { log, save }) =>
      handleLogMutationSuccess(queryClient, {
        media: log.media,
        nextStatus: save.log.status,
        prevStatus: log.status,
        extraInvalidate: opts?.extraInvalidate,
        onSuccess: opts?.onSuccess,
      }),
  })
}

export function useDeleteLogMutation(opts?: { onSuccess?: () => void }) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: deleteLog,
    onSuccess: () => {
      invalidateLogCaches(queryClient)
      opts?.onSuccess?.()
    },
  })
}

export function useCreateMediaAndLogMutation<T extends MediaResult = MediaResult>(
  opts?: { extraInvalidate?: QueryKey[]; onSuccess?: () => void }
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ media, save, parent }: { media: T; save: JournalSave; parent?: MediaResult | null }) =>
      createMediaAndLog(media, save.log, parent ?? undefined, save.entry ?? null),
    onSuccess: (_data, { media, save }) =>
      handleLogMutationSuccess(queryClient, {
        media,
        nextStatus: save.log.status,
        includeMedias: true,
        extraInvalidate: opts?.extraInvalidate,
        onSuccess: opts?.onSuccess,
      }),
  })
}

export function useReassignLogMutation(
  logId: string,
  opts?: { onSuccess?: (updated: Log) => void; onError?: (err: unknown) => void }
) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (target: ReassignLogTarget) => reassignLogMedia(logId, target),
    onSuccess: (updated: Log) => {
      invalidateLogCaches(queryClient)
      opts?.onSuccess?.(updated)
    },
    onError: opts?.onError,
  })
}

/** The log as it stands in the `["logs"]` cache, falling back to `fallbackList`, then the passed snapshot. */
export function useLiveLog(log: Log | null | undefined, fallbackList?: Log[]): Log | null {
  const { data: logs } = useQuery({ ...fetchLogsQueryOptions(), enabled: false })
  if (!log) return null
  return logs?.find((l) => l.id === log.id) ?? fallbackList?.find((l) => l.id === log.id) ?? log
}

export function toggleCollectionId(ids: string[], collectionId: string, isMember: boolean): string[] {
  const next = new Set(ids)
  if (isMember) next.delete(collectionId)
  else next.add(collectionId)
  return [...next]
}

/** Toggles a collection id on the matching log in `["logs"]`; returns false when that log isn't cached. */
export function patchCachedLogCollectionIds(
  queryClient: QueryClient,
  logId: string,
  collectionId: string,
  isMember: boolean,
  prevLogs?: Log[]
): boolean {
  const logs = prevLogs ?? queryClient.getQueryData<Log[]>(fetchLogsQueryOptions().queryKey)
  if (!logs) return false
  let found = false
  const next = logs.map((log) => {
    if (log.id !== logId) return log
    found = true
    return { ...log, collectionIds: toggleCollectionId(log.collectionIds ?? [], collectionId, isMember) }
  })
  if (found) queryClient.setQueryData(fetchLogsQueryOptions().queryKey, next)
  return found
}
