import { useState } from "react"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import EmptyState from "@/components/EmptyState"
import { PageShell } from "@/components/layout/PageShell"
import { createCollection } from "@/api/collections"
import { EMPTY_LINES, pickLoadingLine } from "@/lib/whimsy"
import { CollectionCard } from "@/components/collections/CollectionCard"
import { CollectionDetailView } from "@/components/collections/CollectionDetailView"
import { EditCollectionDialog } from "@/components/collections/EditCollectionDialog"
import type { CreateCollectionInput } from "@/types/mainTypes"
import { fetchCollectionsQueryOptions } from "@/queryOptions/collectionQueryOptions"

export default function CollectionsSection() {
  const queryClient = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [newDialogOpen, setNewDialogOpen] = useState(false)
  const [loadingLine] = useState(() => pickLoadingLine())

  const { data: collections = [], isLoading: isListLoading } = useQuery(
    fetchCollectionsQueryOptions()
  )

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
