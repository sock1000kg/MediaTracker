import { useCallback, useEffect, useMemo, useState } from "react"

import { ExportPreviewDialog } from "@/components/dialogs/ExportPreviewDialog"
import { SegmentedControl } from "@/components/ui/segmented-control"
import {
  buildCollectionPosterData,
  renderCollectionPosterCanvas,
  type PosterGridMode,
} from "@/lib/collectionExport"
import type { ExportCoverFit, ExportTheme } from "@/lib/exportCanvas"
import type { CollectionDetail } from "@/types/mainTypes"

export interface CollectionPosterDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  collection: CollectionDetail
  username?: string | null
}

function slugifyCollectionName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return slug || "poster"
}

export function CollectionPosterDialog({
  open,
  onOpenChange,
  collection,
  username,
}: CollectionPosterDialogProps) {
  const [grid, setGrid] = useState<PosterGridMode>("auto")
  const [showTitles, setShowTitles] = useState(true)
  const [showRatings, setShowRatings] = useState(true)
  const [showRanks, setShowRanks] = useState(collection.ranked)

  // Reset rank-badge default each time the dialog opens
  useEffect(() => {
    if (!open) return
    setShowRanks(collection.ranked)
  }, [open, collection.id, collection.ranked])

  const posterData = useMemo(
    () => buildCollectionPosterData(collection, username),
    [collection, username],
  )

  const coverItems = useMemo(
    () =>
      collection.items.slice(0, 25).map((item) => ({
        id: item.log.media.id,
        imageUrl: item.log.media.imageUrl ?? null,
      })),
    [collection.items],
  )

  const renderCanvas = useCallback(
    (
      canvas: HTMLCanvasElement,
      coversMap: Map<string, HTMLImageElement | null>,
      theme: ExportTheme,
      coverFit: ExportCoverFit,
    ) => {
      renderCollectionPosterCanvas(canvas, posterData, coversMap, {
        theme,
        grid,
        coverFit,
        showTitles,
        showRatings,
        showRanks,
      })
    },
    [posterData, grid, showTitles, showRatings, showRanks],
  )

  return (
    <ExportPreviewDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Export collection poster"
      description={
        <>Preview and download a shareable poster PNG for &ldquo;{collection.name}&rdquo;.</>
      }
      canvasAriaLabel={`Poster preview for ${collection.name}`}
      themeAriaLabel="Poster theme"
      filename={`collection-${slugifyCollectionName(collection.name)}.png`}
      coverItems={coverItems}
      renderCanvas={renderCanvas}
      controls={
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">Grid</span>
          <SegmentedControl
            ariaLabel="Poster grid"
            tone="card"
            value={grid}
            onChange={setGrid}
            options={[
              { value: "auto", label: "Auto" },
              { value: "3x3", label: "3×3" },
              { value: "4x4", label: "4×4" },
              { value: "5x5", label: "5×5" },
            ]}
          />
        </div>
      }
      controlsAfterTheme={
        <fieldset className="flex flex-col gap-2">
          <legend className="text-xs font-medium text-muted-foreground mb-1">Display</legend>
          <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showTitles}
              onChange={(e) => setShowTitles(e.target.checked)}
              className="size-4 rounded border-border accent-primary"
            />
            Show titles
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showRatings}
              onChange={(e) => setShowRatings(e.target.checked)}
              className="size-4 rounded border-border accent-primary"
            />
            Show ratings
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showRanks}
              onChange={(e) => setShowRanks(e.target.checked)}
              className="size-4 rounded border-border accent-primary"
            />
            Show rank badges
          </label>
        </fieldset>
      }
    />
  )
}
