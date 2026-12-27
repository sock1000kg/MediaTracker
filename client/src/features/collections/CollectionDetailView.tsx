import { useState, useRef, useEffect } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, Download, Pencil, Plus, Trash2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { RankInput } from "./RankInput"
import BlueDude from "@/components/BlueDude"
import { PageShell } from "@/components/layout/PageShell"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { DropdownMenuItem } from "@/components/ui/dropdown-menu"
import {
  updateCollection,
  deleteCollection,
  addCollectionItem,
  removeCollectionItem,
  reorderCollection,
} from "@/api/collections"
import { moveItem, buildOrderPayload } from "@/lib/collectionHelpers"
import { EMPTY_LINES, pickLoadingLine } from "@/lib/whimsy"
import { EditCollectionDialog } from "./EditCollectionDialog"
import { AddLogsDialog } from "./AddLogsDialog"
import { CollectionPosterDialog } from "./CollectionPosterDialog"
import { ViewControls } from "@/components/media-view/ViewControls"
import { useStoredView } from "@/hooks/useStoredView"
import { usePreferences } from "@/hooks/usePreferences"
import { LogRow } from "@/features/logs/LogRow"
import { LogTile } from "@/features/logs/LogTile"
import { LogJournalDialog } from "@/features/logs"
import { ConfirmDeleteDialog } from "@/components/dialogs/ConfirmDeleteDialog"
import { deleteWarningLog } from "@/api/logs"
import { useDeleteLogMutation, useEditLogMutation, useLiveLog } from "@/hooks/useLogMutations"
import type {
  CollectionDetail,
  CollectionItem,
  CreateCollectionInput,
  DialogName,
  Log,
} from "@/types/mainTypes"
import { fetchLogsQueryOptions } from "@/queryOptions/fetchLogsQueryOptions"
import { fetchCollectionsQueryOptions, fetchCollectionQueryOptions } from "@/queryOptions/collectionQueryOptions"
import { fetchMeQueryOptions } from "@/queryOptions/fetchMeQueryOptions"

interface CollectionDetailViewProps {
  collectionId: string
  onBack: () => void
}

/** Detail view for a single collection: items, ranking, editing, and log membership. */
export function CollectionDetailView({ collectionId, onBack }: CollectionDetailViewProps) {
  const { prefs } = usePreferences()
  const queryClient = useQueryClient()
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [addLogsDialogOpen, setAddLogsDialogOpen] = useState(false)
  const [posterDialogOpen, setPosterDialogOpen] = useState(false)
  const [announcement, setAnnouncement] = useState("")
  const [loadingLine] = useState(() => pickLoadingLine())
  const [openLogDialog, setOpenLogDialog] = useState<DialogName>(null)
  const [targetLog, setTargetLog] = useState<Log | null>(null)
  const [view, setView] = useStoredView("collections.view")
  const focusPendingRef = useRef<{ logId: string; action: string } | null>(null)

  const detailOptions = fetchCollectionQueryOptions(collectionId)
  const detailKey = detailOptions.queryKey

  const { data: me } = useQuery(fetchMeQueryOptions())

  const {
    data: activeCollection,
    isLoading: isDetailLoading,
    error: detailError,
  } = useQuery(detailOptions)

  const items = activeCollection?.items ?? []

  // Restore focus after optimistic reorder
  useEffect(() => {
    if (focusPendingRef.current) {
      const { logId, action } = focusPendingRef.current
      focusPendingRef.current = null
      requestAnimationFrame(() => {
        const btn = document.querySelector<HTMLButtonElement>(
          `button[data-log-id="${logId}"][data-action="${action}"]`
        )
        btn?.focus()
      })
    }
  }, [activeCollection?.items])

  const invalidateCollection = (includeLogs = false) => {
    queryClient.invalidateQueries({ queryKey: detailKey })
    queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
    if (includeLogs) {
      queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
    }
  }

  const updateMutation = useMutation({
    mutationFn: (values: CreateCollectionInput) => updateCollection(collectionId, values),
    onSuccess: () => invalidateCollection(),
  })

  const deleteMutation = useMutation({
    mutationFn: () => deleteCollection(collectionId),
    onSuccess: () => {
      setDeleteDialogOpen(false)
      queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
      onBack()
    },
  })

  const reorderMutation = useMutation({
    mutationFn: async (nextItems: CollectionItem[]) => {
      const payload = buildOrderPayload(nextItems)
      return reorderCollection(collectionId, payload.logIds)
    },
    onMutate: async (nextItems) => {
      await queryClient.cancelQueries({ queryKey: detailKey })
      const previous = queryClient.getQueryData<CollectionDetail>(detailKey)
      queryClient.setQueryData<CollectionDetail>(detailKey, (old) =>
        old ? { ...old, items: nextItems } : old
      )
      return { previous }
    },
    onError: (_err, _nextItems, context) => {
      if (context?.previous) {
        queryClient.setQueryData(detailKey, context.previous)
        setAnnouncement("Couldn't save the new order")
      }
    },
    onSettled: () => {
      invalidateCollection()
    },
  })

  const removeItemMutation = useMutation({
    mutationFn: (logId: string) => removeCollectionItem(collectionId, logId),
    onSuccess: () => invalidateCollection(true),
    onError: () => setAnnouncement("Couldn't remove item from collection"),
  })

  const editLogMutation = useEditLogMutation({ onSuccess: () => setOpenLogDialog(null) })

  const deleteLogMutation = useDeleteLogMutation({
    onSuccess: () => {
      setOpenLogDialog(null)
      setTargetLog(null)
    },
  })

  const liveTargetLog = useLiveLog(targetLog, items.map((i) => i.log))

  const handleEditClick = (log: Log) => {
    setTargetLog(log)
    setOpenLogDialog("logForm")
  }

  const handleDeleteClick = (log: Log) => {
    setTargetLog(log)
    setOpenLogDialog("deleteConfirm")
  }

  const handleMove = (index: number, newIndex: number, action = "rank") => {
    if (newIndex < 0 || newIndex >= items.length || index === newIndex) return

    const item = items[index]
    const nextItems = moveItem(items, index, newIndex)

    focusPendingRef.current = { logId: item.log.id, action }
    setAnnouncement(`Moved ${item.log.media.title} to position ${newIndex + 1}`)
    reorderMutation.mutate(nextItems)
  }

  const handleApplyLogsDiff = async (diff: { added: string[]; removed: string[] }) => {
    try {
      await Promise.all([
        ...diff.added.map((id) => addCollectionItem(collectionId, id)),
        ...diff.removed.map((id) => removeCollectionItem(collectionId, id)),
      ])
    } finally {
      invalidateCollection(true)
    }
  }

  const backButton = (
    <Button
      variant="ghost"
      size="sm"
      onClick={onBack}
      className="gap-1.5 -ml-2 text-muted-foreground hover:text-foreground"
      aria-label="Back to collections"
    >
      <ArrowLeft className="size-4" aria-hidden="true" />
      Back to collections
    </Button>
  )

  if (isDetailLoading) {
    return (
      <PageShell back={backButton} title="Collection">
        <p className="font-hand text-lg text-muted-foreground animate-pulse">{loadingLine}</p>
      </PageShell>
    )
  }

  if (detailError || !activeCollection) {
    return (
      <PageShell back={backButton} title="Collection">
        <p className="text-sm text-destructive">Collection not found.</p>
      </PageShell>
    )
  }

  const countLabel = `${items.length} ${items.length === 1 ? "item" : "items"}${
    activeCollection.ranked ? " · Ranked" : ""
  }`

  return (
    <PageShell
      back={backButton}
      title={
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold break-words">
            {activeCollection.name}
          </h1>
          <p className="text-xs text-muted-foreground mt-1 tabular-nums">{countLabel}</p>
        </div>
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <ViewControls view={view} onView={setView} />
          <Button
            size="sm"
            variant="amber"
            className="rounded-full"
            onClick={() => setAddLogsDialogOpen(true)}
            aria-label="Add logs to collection"
          >
            <Plus className="size-4" aria-hidden="true" />
            Add logs
          </Button>
          {items.length > 0 && (
            <Button
              size="sm"
              variant="outline"
              className="rounded-full"
              onClick={() => setPosterDialogOpen(true)}
              aria-label={`Export poster for ${activeCollection.name}`}
            >
              <Download className="size-4" aria-hidden="true" />
              Export poster
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            className="rounded-full"
            onClick={() => setEditDialogOpen(true)}
            aria-label={`Edit ${activeCollection.name}`}
          >
            <Pencil className="size-4" aria-hidden="true" />
            Edit
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="rounded-full text-destructive hover:bg-destructive/10"
            onClick={() => setDeleteDialogOpen(true)}
            aria-label={`Delete ${activeCollection.name}`}
          >
            <Trash2 className="size-4" aria-hidden="true" />
            Delete
          </Button>
        </div>
      }
      controls={
        activeCollection.description ? (
          <p className="text-sm text-muted-foreground max-w-2xl break-words">
            {activeCollection.description}
          </p>
        ) : undefined
      }
    >
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-8 border border-dashed border-border rounded-lg text-center space-y-4">
          <BlueDude size={48} mood="lookDown" />
          <p className="text-sm text-muted-foreground">{EMPTY_LINES.emptyCollection}</p>
          <Button
            variant="amber"
            size="sm"
            className="rounded-full"
            onClick={() => setAddLogsDialogOpen(true)}
          >
            <Plus className="size-4" aria-hidden="true" />
            Add logs
          </Button>
        </div>
      ) : view === "grid" ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-5">
          {items.map((item, index) => (
            <LogTile
              key={item.log.id}
              log={item.log}
              hideCategories={Boolean(prefs.hideCategories)}
              badge={
                activeCollection.ranked ? (
                  <RankInput
                    rank={index + 1}
                    total={items.length}
                    title={item.log.media.title}
                    logId={item.log.id}
                    onRank={(rank) => handleMove(index, rank - 1)}
                    className="h-5 text-[11px]"
                  />
                ) : undefined
              }
              onEdit={handleEditClick}
              onDelete={handleDeleteClick}
              extraMenuItems={
                <DropdownMenuItem onSelect={() => removeItemMutation.mutate(item.log.id)}>
                  Remove from collection
                </DropdownMenuItem>
              }
            />
          ))}
        </ul>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((item, index) => (
            <LogRow
              key={item.log.id}
              log={item.log}
              hideCategories={Boolean(prefs.hideCategories)}
              onEdit={handleEditClick}
              onDelete={handleDeleteClick}
              leading={
                activeCollection.ranked ? (
                  <RankInput
                    rank={index + 1}
                    total={items.length}
                    title={item.log.media.title}
                    logId={item.log.id}
                    onRank={(rank) => handleMove(index, rank - 1)}
                    className="h-8 text-base"
                  />
                ) : undefined
              }
              extraMenuItems={
                <DropdownMenuItem onSelect={() => removeItemMutation.mutate(item.log.id)}>
                  Remove from collection
                </DropdownMenuItem>
              }
            />
          ))}
        </ul>
      )}

      <EditCollectionDialog
        open={editDialogOpen}
        onOpenChange={setEditDialogOpen}
        initialValues={{
          name: activeCollection.name,
          description: activeCollection.description,
          ranked: activeCollection.ranked,
        }}
        title="Edit collection"
        submitText="Save changes"
        onSubmit={async (values) => {
          await updateMutation.mutateAsync(values)
        }}
      />

      <AddLogsDialog
        open={addLogsDialogOpen}
        onOpenChange={setAddLogsDialogOpen}
        collectionId={activeCollection.id}
        collectionTitle={activeCollection.name}
        initialLogIds={items.map((it) => it.log.id)}
        onApply={handleApplyLogsDiff}
      />

      <CollectionPosterDialog
        open={posterDialogOpen}
        onOpenChange={setPosterDialogOpen}
        collection={activeCollection}
        username={me?.username ?? null}
      />

      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <div className="flex items-center gap-2">
              <BlueDude size={32} mood="lookAway" />
              <AlertDialogTitle className="font-display font-semibold">
                Delete collection?
              </AlertDialogTitle>
            </div>
            <AlertDialogDescription>
              Are you sure you want to delete &ldquo;{activeCollection.name}&rdquo;? Your logs
              will be kept.
            </AlertDialogDescription>
            <p className="font-hand text-muted-foreground">
              it&apos;ll be like it never happened.
            </p>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              size="sm"
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate()}
            >
              {deleteMutation.isPending ? "Deleting…" : "Delete"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {liveTargetLog && (
        <LogJournalDialog
          open={openLogDialog === "logForm"}
          onOpenChange={(isOpen) => setOpenLogDialog(isOpen ? "logForm" : null)}
          media={liveTargetLog.media}
          log={liveTargetLog}
          onSave={(save) => editLogMutation.mutateAsync({ log: liveTargetLog, save })}
        />
      )}

      <ConfirmDeleteDialog
        open={openLogDialog === "deleteConfirm"}
        onOpenChange={(isOpen) => setOpenLogDialog(isOpen ? "deleteConfirm" : null)}
        target={targetLog}
        onWarning={deleteWarningLog}
        onDelete={deleteLogMutation.mutateAsync}
      />
    </PageShell>
  )
}
