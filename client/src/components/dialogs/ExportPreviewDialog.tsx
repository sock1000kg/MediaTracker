import { useEffect, useRef, useState, type ReactNode } from "react"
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
  downloadCanvasPng,
  loadCoverImages,
  type ExportCoverFit,
  type ExportTheme,
} from "@/lib/exportCanvas"
import { getThemePref, resolveDark } from "@/lib/theme"

export interface ExportCoverItem {
  id: string
  imageUrl?: string | null
}

export interface ExportPreviewDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: ReactNode
  canvasAriaLabel: string
  themeAriaLabel?: string
  filename: string
  coverItems: ExportCoverItem[]
  renderCanvas: (
    canvas: HTMLCanvasElement,
    coversMap: Map<string, HTMLImageElement | null>,
    theme: ExportTheme,
    coverFit: ExportCoverFit,
  ) => void
  controls?: ReactNode
  controlsAfterTheme?: ReactNode
}

function initialExportTheme(): ExportTheme {
  return resolveDark(getThemePref()) ? "dark" : "light"
}

export function ExportPreviewDialog({
  open,
  onOpenChange,
  title,
  description,
  canvasAriaLabel,
  themeAriaLabel = "Theme",
  filename,
  coverItems,
  renderCanvas,
  controls,
  controlsAfterTheme,
}: ExportPreviewDialogProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [theme, setTheme] = useState<ExportTheme>(initialExportTheme)
  const [coverFit, setCoverFit] = useState<ExportCoverFit>("cover")
  const [isLoadingCovers, setIsLoadingCovers] = useState(false)
  const [coversMap, setCoversMap] = useState<Map<string, HTMLImageElement | null>>(() => new Map())

  useEffect(() => {
    if (!open) return
    setTheme(initialExportTheme())
  }, [open])

  // Fetch cover images through the authenticated proxy whenever the dialog opens or covers change
  useEffect(() => {
    if (!open) return
    let cancelled = false

    const hasAnyUrl = coverItems.some((item) => Boolean(item.imageUrl))
    if (!hasAnyUrl) {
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

  // Render preview canvas whenever covers, theme, cover fit, or render function change
  useEffect(() => {
    if (!open) return
    let cancelled = false

    const draw = () => {
      if (cancelled || !canvasRef.current) return
      renderCanvas(canvasRef.current, coversMap, theme, coverFit)
    }

    draw()

    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(draw).catch(() => undefined)
    }

    return () => {
      cancelled = true
    }
  }, [open, coversMap, theme, coverFit, renderCanvas])

  const handleDownload = () => {
    if (!canvasRef.current) return
    downloadCanvasPng(canvasRef.current, filename)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-[minmax(0,220px)_1fr] sm:items-start">
          <div className="flex flex-col gap-4">
            {controls}

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Cover fit</span>
              <SegmentedControl
                ariaLabel="Cover fit"
                tone="card"
                value={coverFit}
                onChange={setCoverFit}
                options={[
                  { value: "cover", label: "Crop" },
                  { value: "contain", label: "Fit" },
                ]}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Theme</span>
              <SegmentedControl
                ariaLabel={themeAriaLabel}
                tone="card"
                value={theme}
                onChange={setTheme}
                options={[
                  { value: "light", label: "Paper" },
                  { value: "dark", label: "Lamplight" },
                ]}
              />
            </div>

            {controlsAfterTheme}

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
              aria-label={canvasAriaLabel}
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
