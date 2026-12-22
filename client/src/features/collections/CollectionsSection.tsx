import { useState } from "react"
import { useSearchParams } from "react-router-dom"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import EmptyState from "@/components/EmptyState"
import { QueryErrorNotice } from "@/components/QueryErrorNotice"
import { PageShell } from "@/components/layout/PageShell"
import { createCollection } from "@/api/collections"
import { EMPTY_LINES, pickLoadingLine } from "@/lib/whimsy"
import { CollectionCard } from "./CollectionCard"
import { CollectionDetailView } from "./CollectionDetailView"
import { EditCollectionDialog } from "./EditCollectionDialog"
import type { CreateCollectionInput } from "@/types/mainTypes"
import { fetchCollectionsQueryOptions } from "@/queryOptions/collectionQueryOptions"

export default function CollectionsSection() {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedId = searchParams.get("id")
  const [newDialogOpen, setNewDialogOpen] = useState(false)
  const [loadingLine] = useState(() => pickLoadingLine())

  const setSelectedId = (id: string | null) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (id == null) {
          next.delete("id")
        } else {
          next.set("id", id)
        }
        return next
      },
      { replace: false },
    )
  }

  const {
    data: collections = [],
    error,
    isPending: isListPending,
    isFetching,
    refetch,
  } = useQuery(fetchCollectionsQueryOptions())

  const createMutation = useMutation({
    mutationFn: (values: CreateCollectionInput) => createCollection(values),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
      setSelectedId(created.id)
    },
  })

  if (selectedId != null) {
    return (
      <CollectionDetailView
        key={selectedId}
        collectionId={selectedId}
        onBack={() => setSelectedId(null)}
      />
    )
  }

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
      {isListPending && (
        <p className="font-hand text-lg text-muted-foreground animate-pulse">{loadingLine}</p>
      )}
      {error && (
        <QueryErrorNotice
          className="mb-4"
          message={error.message}
          stale={collections.length > 0}
          isRetrying={isFetching}
          onRetry={() => void refetch()}
        />
      )}
      {!isListPending && !error && collections.length === 0 && (
        <EmptyState line={EMPTY_LINES.noCollections} />
      )}
      {!isListPending && collections.length > 0 && (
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
