import { useState, useRef, useEffect } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeft,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { RankInput } from "@/components/collections/RankInput"
import EmptyState from "@/components/EmptyState"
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
  createCollection,
  updateCollection,
  deleteCollection,
  addCollectionItem,
  removeCollectionItem,
  reorderCollection,
} from "@/api/collections"
import { moveItem, buildOrderPayload } from "@/lib/collectionHelpers"
import { EMPTY_LINES, pickLoadingLine } from "@/lib/whimsy"
import { CollectionCard } from "@/components/collections/CollectionCard"
import { EditCollectionDialog } from "@/components/collections/EditCollectionDialog"
import { AddLogsDialog } from "@/components/collections/AddLogsDialog"
import { ViewControls } from "@/components/media-view/ViewControls"
import { useStoredView } from "@/hooks/useStoredView"
import { LogRow } from "@/components/logs/LogRow"
import { LogTile } from "@/components/logs/LogTile"
import { LogJournalDialog, type JournalSave } from "@/components/logs/LogJournalDialog"
import { ConfirmDeleteDialog } from "@/components/dialogs/ConfirmDeleteDialog"
import { editLog, deleteLog, deleteWarningLog } from "@/api/logs"
import { mediaChildrenBaseKey } from "@/queryOptions/fetchMediaChildrenQueryOptions"
import type {
  CollectionItem,
  CreateCollectionInput,
  DialogName,
  Log,
} from "@/types/mainTypes"
import { fetchTagsQueryOptions } from "@/queryOptions/fetchTagsQueryOptions"
import { lettersBaseKey } from "@/queryOptions/letterQueryOptions"
import { fetchLogsQueryOptions } from "@/queryOptions/fetchLogsQueryOptions"
import { fetchCollectionsQueryOptions, fetchCollectionQueryOptions } from "@/queryOptions/collectionQueryOptions"

export default function CollectionsSection() {
  const queryClient = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [newDialogOpen, setNewDialogOpen] = useState(false)
  const [editDialogOpen, setEditDialogOpen] = useState(false)
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false)
  const [addLogsDialogOpen, setAddLogsDialogOpen] = useState(false)
  const [announcement, setAnnouncement] = useState("")
  const [loadingLine] = useState(() => pickLoadingLine())

  // Log editing & deleting
  const [openLogDialog, setOpenLogDialog] = useState<DialogName>(null)
  const [targetLog, setTargetLog] = useState<Log | null>(null)

  // View mode persisted under collections.view (default "list")
  const [view, setView] = useStoredView("collections.view")

  // Focus retention ref
  const focusPendingRef = useRef<{ logId: string; action: string } | null>(null)

  // Local optimistic items for the active collection detail view
  const [optimisticItems, setOptimisticItems] = useState<CollectionItem[] | null>(null)

  // Query collections list
  const {
    data: collections = [],
    isLoading: isListLoading,
  } = useQuery({
    ...fetchCollectionsQueryOptions(),
  })

  // Query active collection detail
  const {
    data: activeCollection,
    isLoading: isDetailLoading,
    error: detailError,
  } = useQuery({
    ...fetchCollectionQueryOptions(selectedId),
  })

  // Keep optimisticItems in sync with fetched activeCollection
  useEffect(() => {
    if (activeCollection) {
      setOptimisticItems(activeCollection.items)
    } else {
      setOptimisticItems(null)
    }
  }, [activeCollection])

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
  }, [optimisticItems])

  // Mutations
  const createMutation = useMutation({
    mutationFn: (values: CreateCollectionInput) => createCollection(values),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
      setSelectedId(created.id)
    },
  })

  const updateMutation = useMutation({
    mutationFn: (values: CreateCollectionInput) => {
      if (!selectedId) throw new Error("No collection selected")
      return updateCollection(selectedId, values)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchCollectionQueryOptions(selectedId).queryKey })
    },
  })

  const deleteMutation = useMutation({
    mutationFn: () => {
      if (!selectedId) throw new Error("No collection selected")
      return deleteCollection(selectedId)
    },
    onSuccess: () => {
      setDeleteDialogOpen(false)
      setSelectedId(null)
      queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
    },
  })

  const reorderMutation = useMutation({
    mutationFn: async ({
      collectionId,
      items,
    }: {
      collectionId: string
      items: CollectionItem[]
    }) => {
      const payload = buildOrderPayload(items)
      return reorderCollection(collectionId, payload.logIds)
    },
    onError: (_err, { collectionId }) => {
      // Back to the last order the server sent. The refetch alone wouldn't do it: unchanged data doesn't re-run the sync effect.
      if (collectionId === selectedId && activeCollection) {
        setOptimisticItems(activeCollection.items)
        setAnnouncement("Couldn't save the new order")
      }
    },
    onSettled: (_data, _err, { collectionId }) => {
      queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchCollectionQueryOptions(collectionId).queryKey })
    },
  })

  const editLogMutation = useMutation({
    mutationFn: ({ log, save }: { log: Log; save: JournalSave }) => editLog({ id: log.id, ...save.log }, save.entries),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: fetchCollectionQueryOptions(selectedId).queryKey })
      queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: mediaChildrenBaseKey })
      queryClient.invalidateQueries({ queryKey: fetchTagsQueryOptions().queryKey })
      setOpenLogDialog(null)
    },
  })

  const deleteLogMutation = useMutation({
    mutationFn: deleteLog,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: fetchCollectionQueryOptions(selectedId).queryKey })
      queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: lettersBaseKey })
      queryClient.invalidateQueries({ queryKey: fetchTagsQueryOptions().queryKey })
      setOpenLogDialog(null)
    },
  })

  const handleEditClick = (log: Log) => {
    setTargetLog(log)
    setOpenLogDialog("logForm")
  }

  const handleDeleteClick = (log: Log) => {
    setTargetLog(log)
    setOpenLogDialog("deleteConfirm")
  }

  const handleMove = (index: number, newIndex: number, action = "rank") => {
    if (!selectedId || !optimisticItems) return
    if (newIndex < 0 || newIndex >= optimisticItems.length || index === newIndex) return

    const item = optimisticItems[index]
    const nextItems = moveItem(optimisticItems, index, newIndex)

    // Save pending focus target
    focusPendingRef.current = { logId: item.log.id, action }

    // Update optimistic list
    setOptimisticItems(nextItems)

    // Announce polite live message (1-based position)
    setAnnouncement(`Moved ${item.log.media.title} to position ${newIndex + 1}`)

    reorderMutation.mutate({ collectionId: selectedId, items: nextItems })
  }

  const handleRemoveItem = async (logId: string) => {
    if (!selectedId) return
    try {
      await removeCollectionItem(selectedId, logId)
      queryClient.invalidateQueries({ queryKey: fetchCollectionQueryOptions(selectedId).queryKey })
      queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
    } catch {
      // handled by react-query
    }
  }

  const handleApplyLogsDiff = async (diff: { added: string[]; removed: string[] }) => {
    if (!selectedId) return
    for (const id of diff.added) {
      await addCollectionItem(selectedId, id)
    }
    for (const id of diff.removed) {
      await removeCollectionItem(selectedId, id)
    }
    queryClient.invalidateQueries({ queryKey: fetchCollectionQueryOptions(selectedId).queryKey })
    queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
    queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
  }

  // Live polite region always mounted
  const liveRegion = (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {announcement}
    </div>
  )

  // --------------------------------------------------------------------------
  // Detail View
  // --------------------------------------------------------------------------
  if (selectedId != null) {
    if (isDetailLoading) {
      return (
        <PageShell
          back={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedId(null)}
              className="gap-1.5 -ml-2 text-muted-foreground hover:text-foreground"
              aria-label="Back to collections"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to collections
            </Button>
          }
          title="Collection"
        >
          <p className="font-hand text-lg text-muted-foreground animate-pulse">{loadingLine}</p>
        </PageShell>
      )
    }

    if (detailError || !activeCollection) {
      return (
        <PageShell
          back={
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedId(null)}
              className="gap-1.5 -ml-2 text-muted-foreground hover:text-foreground"
              aria-label="Back to collections"
            >
              <ArrowLeft className="size-4" aria-hidden="true" />
              Back to collections
            </Button>
          }
          title="Collection"
        >
          <p className="text-sm text-destructive">Collection not found.</p>
        </PageShell>
      )
    }

    const items = optimisticItems ?? activeCollection.items
    const countLabel = `${items.length} ${items.length === 1 ? "item" : "items"}${
      activeCollection.ranked ? " · Ranked" : ""
    }`
    // Keep the open dialog's log live while its item stays in this collection
    const liveTargetLog = targetLog
      ? (activeCollection.items.find((i) => i.log.id === targetLog.id)?.log ?? targetLog)
      : null

    return (
      <PageShell
        back={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSelectedId(null)}
            className="gap-1.5 -ml-2 text-muted-foreground hover:text-foreground"
            aria-label="Back to collections"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to collections
          </Button>
        }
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
        {liveRegion}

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
                  <DropdownMenuItem onSelect={() => handleRemoveItem(item.log.id)}>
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
                  <DropdownMenuItem onSelect={() => handleRemoveItem(item.log.id)}>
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

  // --------------------------------------------------------------------------
  // Index View (Collections Grid)
  // --------------------------------------------------------------------------
  return (
    <PageShell
      title="Collections"
      actions={
        <Button
          variant="amber"
          size="default"
          className="rounded-full"
          onClick={() => setNewDialogOpen(true)}
          aria-label="Create new collection"
        >
          <Plus className="size-4" aria-hidden="true" />
          New collection
        </Button>
      }
    >
      {liveRegion}

      {isListLoading ? (
        <p className="font-hand text-lg text-muted-foreground animate-pulse">{loadingLine}</p>
      ) : collections.length === 0 ? (
        <EmptyState line={EMPTY_LINES.noCollections} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {collections.map((col) => (
            <CollectionCard
              key={col.id}
              collection={col}
              onSelect={(id) => setSelectedId(id)}
            />
          ))}
        </div>
      )}

      <EditCollectionDialog
        open={newDialogOpen}
        onOpenChange={setNewDialogOpen}
        title="New collection"
        submitText="Create collection"
        onSubmit={async (values) => {
          await createMutation.mutateAsync(values)
        }}
      />
    </PageShell>
  )
}
