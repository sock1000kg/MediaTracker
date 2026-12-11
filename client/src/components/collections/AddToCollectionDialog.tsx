import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Plus } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  createCollection,
  addCollectionItem,
  removeCollectionItem,
} from "@/api/collections"
import { normalizeCollectionName } from "@/lib/collectionHelpers"
import { useLimits } from "@/hooks/useLimits"
import type { CollectionDetail, CollectionSummary, Log } from "@/types/mainTypes"
import { fetchLogsQueryOptions } from "@/queryOptions/fetchLogsQueryOptions"
import { fetchCollectionsQueryOptions, fetchCollectionQueryOptions } from "@/queryOptions/collectionQueryOptions"

interface AddToCollectionDialogProps {
  log: Log
  open: boolean
  onOpenChange: (open: boolean) => void
}

function toggleId(ids: string[], collectionId: string, isMember: boolean): string[] {
  const next = new Set(ids)
  if (isMember) next.delete(collectionId)
  else next.add(collectionId)
  return [...next]
}

export function AddToCollectionDialog({ log, open, onOpenChange }: AddToCollectionDialogProps) {
  const queryClient = useQueryClient()
  const limits = useLimits()
  const [newColName, setNewColName] = useState("")
  const [error, setError] = useState<string | null>(null)
  // Only used when this log isn't in the `["logs"]` cache (e.g. opened from CollectionsSection).
  const [optimisticIds, setOptimisticIds] = useState<string[] | null>(null)

  useEffect(() => {
    setOptimisticIds(null)
  }, [log.id, open])

  const { data: collections = [], isLoading } = useQuery({
    ...fetchCollectionsQueryOptions(),
    enabled: open,
  })

  const { data: cachedLogs } = useQuery({ ...fetchLogsQueryOptions(), enabled: false })
  const cachedLog = cachedLogs?.find((l) => l.id === log.id)
  const effectiveIds = cachedLog ? (cachedLog.collectionIds ?? []) : (optimisticIds ?? log.collectionIds ?? [])
  const currentIds = new Set(effectiveIds)

  const toggleMutation = useMutation({
    mutationFn: async ({ collectionId, isMember }: { collectionId: string; isMember: boolean }) => {
      if (isMember) {
        await removeCollectionItem(collectionId, log.id)
      } else {
        await addCollectionItem(collectionId, log.id)
      }
    },
    onMutate: async ({ collectionId, isMember }) => {
      await Promise.all([
        queryClient.cancelQueries({ queryKey: fetchLogsQueryOptions().queryKey }),
        queryClient.cancelQueries({ queryKey: fetchCollectionsQueryOptions().queryKey }),
        queryClient.cancelQueries({ queryKey: fetchCollectionQueryOptions(collectionId).queryKey }),
      ])
      const prevLogs = queryClient.getQueryData<Log[]>(fetchLogsQueryOptions().queryKey)
      const prevCollections = queryClient.getQueryData<CollectionSummary[]>(fetchCollectionsQueryOptions().queryKey)
      const prevCollection = queryClient.getQueryData<CollectionDetail>(fetchCollectionQueryOptions(collectionId).queryKey)
      const prevOptimistic = optimisticIds

      let foundInLogs = false
      if (prevLogs) {
        const next = prevLogs.map((l) => {
          if (l.id !== log.id) return l
          foundInLogs = true
          return { ...l, collectionIds: toggleId(l.collectionIds ?? [], collectionId, isMember) }
        })
        if (foundInLogs) queryClient.setQueryData(fetchLogsQueryOptions().queryKey, next)
      }
      if (!foundInLogs) {
        setOptimisticIds(toggleId(optimisticIds ?? log.collectionIds ?? [], collectionId, isMember))
      }

      if (prevCollections) {
        queryClient.setQueryData<CollectionSummary[]>(
          fetchCollectionsQueryOptions().queryKey,
          prevCollections.map((col) =>
            col.id === collectionId
              ? { ...col, count: Math.max(0, col.count + (isMember ? -1 : 1)) }
              : col
          )
        )
      }

      return { collectionId, prevLogs, prevCollections, prevCollection, prevOptimistic }
    },
    onError: (err: unknown, _vars, context) => {
      if (context) {
        if (context.prevLogs !== undefined) {
          queryClient.setQueryData(fetchLogsQueryOptions().queryKey, context.prevLogs)
        }
        if (context.prevCollections !== undefined) {
          queryClient.setQueryData(fetchCollectionsQueryOptions().queryKey, context.prevCollections)
        }
        if (context.prevCollection !== undefined) {
          queryClient.setQueryData(
            fetchCollectionQueryOptions(context.collectionId).queryKey,
            context.prevCollection
          )
        }
        setOptimisticIds(context.prevOptimistic)
      }
      setError(err instanceof Error ? err.message : "Failed to update collection")
    },
    onSettled: (_data, _err, { collectionId }) => {
      queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchCollectionQueryOptions(collectionId).queryKey })
      queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
    },
  })

  const createMutation = useMutation({
    mutationFn: async (name: string) => {
      const created = await createCollection({ name })
      await addCollectionItem(created.id, log.id)
      return created
    },
    onSuccess: (created) => {
      setNewColName("")
      setError(null)

      let foundInLogs = false
      const prevLogs = queryClient.getQueryData<Log[]>(fetchLogsQueryOptions().queryKey)
      if (prevLogs) {
        const next = prevLogs.map((l) => {
          if (l.id !== log.id) return l
          foundInLogs = true
          return { ...l, collectionIds: toggleId(l.collectionIds ?? [], created.id, false) }
        })
        if (foundInLogs) queryClient.setQueryData(fetchLogsQueryOptions().queryKey, next)
      }
      if (!foundInLogs) {
        setOptimisticIds(toggleId(optimisticIds ?? log.collectionIds ?? [], created.id, false))
      }

      const prevCollections = queryClient.getQueryData<CollectionSummary[]>(
        fetchCollectionsQueryOptions().queryKey
      )
      if (prevCollections && !prevCollections.some((c) => c.id === created.id)) {
        const summary: CollectionSummary = { ...created, count: 1, covers: [] }
        queryClient.setQueryData(fetchCollectionsQueryOptions().queryKey, [summary, ...prevCollections])
      }

      queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchCollectionQueryOptions(created.id).queryKey })
      queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
    },
    onError: (err: unknown) => {
      setError(err instanceof Error ? err.message : "Failed to create collection")
    },
  })

  const handleToggle = (collectionId: string, isMember: boolean) => {
    setError(null)
    toggleMutation.mutate({ collectionId, isMember })
  }

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault()
    const norm = normalizeCollectionName(newColName, limits.collections.nameMaxLength)
    if (!norm) {
      setError(`Please enter a valid collection name (1-${limits.collections.nameMaxLength} characters)`)
      return
    }
    setError(null)
    createMutation.mutate(norm)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="font-display">Add to collection</DialogTitle>
          <DialogDescription>
            Choose which collections include &ldquo;{log.media.title}&rdquo;
          </DialogDescription>
        </DialogHeader>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <div className="max-h-60 overflow-y-auto space-y-2 py-2">
          {isLoading ? (
            <p className="font-hand text-lg text-muted-foreground">Loading collections…</p>
          ) : collections.length === 0 ? (
            <p className="text-sm text-muted-foreground">No collections yet. Create one below.</p>
          ) : (
            collections.map((col) => {
              const isMember = currentIds.has(col.id)
              return (
                <label
                  key={col.id}
                  className="flex items-center justify-between rounded-md p-2 hover:bg-muted/50 cursor-pointer"
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={isMember}
                      disabled={toggleMutation.isPending}
                      onChange={() => handleToggle(col.id, isMember)}
                      className="size-4 rounded border-border-strong text-primary focus:ring-ring"
                      aria-label={`Include in ${col.name}`}
                    />
                    <span className="text-sm font-medium">{col.name}</span>
                  </div>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {col.count} {col.count === 1 ? "item" : "items"}
                  </span>
                </label>
              )
            })
          )}
        </div>

        <form onSubmit={handleCreate} className="flex gap-2 pt-2 border-t border-border">
          <Input
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            placeholder="New collection name…"
            maxLength={limits.collections.nameMaxLength}
            className="flex-1"
            aria-label="New collection name"
          />
          <Button
            type="submit"
            size="sm"
            variant="default"
            disabled={createMutation.isPending || !newColName.trim()}
          >
            <Plus className="size-4" aria-hidden="true" />
            Create
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
