import { useEffect, useMemo, useRef, useState } from "react"
import { Download, Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { SegmentedControl } from "@/components/ui/segmented-control"
import {
  buildCollectionPosterData,
  renderCollectionPosterCanvas,
  type PosterGridMode,
} from "@/lib/collectionExport"
import {
  downloadCanvasPng,
  loadCoverImages,
  type ExportTheme,
} from "@/lib/exportCanvas"
import { getThemePref, resolveDark } from "@/lib/theme"
import type { CollectionDetail } from "@/types/mainTypes"

export interface CollectionPosterDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  collection: CollectionDetail
  username?: string | null
}

function initialExportTheme(): ExportTheme {
  return resolveDark(getThemePref()) ? "dark" : "light"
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const [grid, setGrid] = useState<PosterGridMode>("auto")
  const [theme, setTheme] = useState<ExportTheme>(initialExportTheme)
  const [showTitles, setShowTitles] = useState(true)
  const [showRatings, setShowRatings] = useState(true)
  const [showRanks, setShowRanks] = useState(collection.ranked)
  const [isLoadingCovers, setIsLoadingCovers] = useState(false)
  const [coversMap, setCoversMap] = useState<Map<string, HTMLImageElement | null>>(() => new Map())

  // Reset theme & rank-badge default each time the dialog opens
  useEffect(() => {
    if (!open) return
    setTheme(initialExportTheme())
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

  useEffect(() => {
    if (!open) return
    let cancelled = false

    if (!coverItems.some((item) => Boolean(item.imageUrl))) {
      setCoversMap(new Map())
      setIsLoadingCovers(false)
      return
    }

    setIsLoadingCovers(true)
    loadCoverImages(coverItems)
      .then((loaded) => {
        if (!cancelled) {
          setCoversMap(loaded)
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoadingCovers(false)
        }
      })

    return () => {
      cancelled = true
    }
  }, [open, coverItems])

  // Render preview canvas whenever data, covers, or options change
  useEffect(() => {
    if (!open) return
    let cancelled = false

    const draw = () => {
      if (cancelled || !canvasRef.current) return
      renderCollectionPosterCanvas(canvasRef.current, posterData, coversMap, {
        theme,
        grid,
        showTitles,
        showRatings,
        showRanks,
      })
    }

    draw()

    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(draw).catch(() => undefined)
    }

    return () => {
      cancelled = true
    }
  }, [open, posterData, coversMap, theme, grid, showTitles, showRatings, showRanks])

  const handleDownload = () => {
    if (!canvasRef.current) return
    const slug = slugifyCollectionName(collection.name)
    downloadCanvasPng(canvasRef.current, `collection-${slug}.png`)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Export collection poster</DialogTitle>
          <DialogDescription>
            Preview and download a shareable poster PNG for &ldquo;{collection.name}&rdquo;.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-[minmax(0,220px)_1fr] sm:items-start">
          <div className="flex flex-col gap-4">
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

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Theme</span>
              <SegmentedControl
                ariaLabel="Poster theme"
                tone="card"
                value={theme}
                onChange={setTheme}
                options={[
                  { value: "light", label: "Paper" },
                  { value: "dark", label: "Lamplight" },
                ]}
              />
            </div>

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

            {isLoadingCovers && (
              <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground" role="status">
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                Loading covers…
              </p>
            )}
          </div>

          <div className="flex min-h-[280px] items-center justify-center">
            <canvas
              ref={canvasRef}
              aria-label={`Poster preview for ${collection.name}`}
              className="block w-auto h-auto max-w-full max-h-[72vh] rounded-lg shadow-sm"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button onClick={handleDownload}>
            <Download className="size-4" aria-hidden="true" />
            Download PNG
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
