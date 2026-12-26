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
import { Label } from "@/components/ui/label"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  downloadCanvasPng,
  loadCoverImages,
  type ExportAspect,
  type ExportTheme,
} from "@/lib/exportCanvas"
import {
  buildRecapData,
  renderRecapCanvas,
  type MusicSubtypeFilter,
} from "@/lib/recapExport"
import { byType, rangeToString, type StatLog, type StatsRange } from "@/lib/stats"
import { typeLabel } from "@/lib/statsView"
import { getThemePref, resolveDark } from "@/lib/theme"

export interface StatsRecapDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  logs: StatLog[]
  range: StatsRange
  defaultType?: string
  username?: string | null
}

function initialExportTheme(): ExportTheme {
  return resolveDark(getThemePref()) ? "dark" : "light"
}

function recapFilename(
  scope: string,
  range: StatsRange,
  aspect: ExportAspect,
  musicSubtype: MusicSubtypeFilter = "all",
): string {
  const safeScope = scope.toLowerCase().replace(/[^a-z0-9]+/g, "-")
  const safeSubtype =
    scope.toLowerCase() === "music" && musicSubtype !== "all" ? `-${musicSubtype}` : ""
  const safeRange = rangeToString(range).replace(/[^a-z0-9]+/g, "-")
  return `recap-${safeScope}${safeSubtype}-${safeRange}-${aspect}.png`
}

export function StatsRecapDialog({
  open,
  onOpenChange,
  logs,
  range,
  defaultType = "all",
  username,
}: StatsRecapDialogProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const typesPresent = useMemo(() => byType(logs), [logs])

  const [scope, setScope] = useState<string>(defaultType)
  const [musicSubtype, setMusicSubtype] = useState<MusicSubtypeFilter>("all")
  const [aspect, setAspect] = useState<ExportAspect>("square")
  const [theme, setTheme] = useState<ExportTheme>(initialExportTheme)
  const [showTitles, setShowTitles] = useState(true)
  const [showRatings, setShowRatings] = useState(true)
  const [isLoadingCovers, setIsLoadingCovers] = useState(false)
  const [coversMap, setCoversMap] = useState<Map<string, HTMLImageElement | null>>(() => new Map())

  const isMusicScope = scope.toLowerCase() === "music"

  const handleScopeChange = (nextScope: string) => {
    setScope(nextScope)
    if (nextScope.toLowerCase() !== "music") {
      setMusicSubtype("all")
    }
  }

  useEffect(() => {
    if (!open) return
    const matched =
      defaultType !== "all"
        ? typesPresent.find((t) => t.type.toLowerCase() === defaultType.toLowerCase())
        : undefined
    setScope(matched?.type ?? "all")
    setMusicSubtype("all")
    setTheme(initialExportTheme())
  }, [open, defaultType, typesPresent])

  const recapData = useMemo(
    () => buildRecapData(logs, range, scope, username, musicSubtype),
    [logs, range, scope, username, musicSubtype],
  )

  const coverItems = useMemo(
    () => recapData.covers.map((c) => ({ id: c.id, imageUrl: c.imageUrl })),
    [recapData.covers],
  )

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

  // Render preview canvas whenever data, covers, theme, or aspect change
  useEffect(() => {
    if (!open) return
    let cancelled = false

    const draw = () => {
      if (cancelled || !canvasRef.current) return
      renderRecapCanvas(canvasRef.current, recapData, coversMap, {
        theme,
        aspect,
        showTitles,
        showRatings,
      })
    }

    draw()

    if (typeof document !== "undefined" && document.fonts?.ready) {
      document.fonts.ready.then(draw).catch(() => undefined)
    }

    return () => {
      cancelled = true
    }
  }, [open, recapData, coversMap, theme, aspect, showTitles, showRatings])

  const handleDownload = () => {
    if (!canvasRef.current) return
    downloadCanvasPng(canvasRef.current, recapFilename(scope, range, aspect, musicSubtype))
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Export recap card</DialogTitle>
          <DialogDescription>
            Preview and download a shareable PNG card for {recapData.periodLabel}.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 sm:grid-cols-[minmax(0,220px)_1fr] sm:items-start">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="recap-scope" className="text-xs text-muted-foreground">
                Card scope
              </Label>
              <Select value={scope} onValueChange={handleScopeChange}>
                <SelectTrigger id="recap-scope" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Summary (All media)</SelectItem>
                  {typesPresent.map((t) => (
                    <SelectItem key={t.type} value={t.type}>
                      {typeLabel(t.type)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {isMusicScope && (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">Music filter</span>
                <SegmentedControl
                  ariaLabel="Music filter"
                  tone="card"
                  value={musicSubtype}
                  onChange={setMusicSubtype}
                  options={[
                    { value: "all", label: "All" },
                    { value: "album", label: "Albums" },
                    { value: "track", label: "Tracks" },
                  ]}
                />
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Format</span>
              <SegmentedControl
                ariaLabel="Card format"
                tone="card"
                value={aspect}
                onChange={setAspect}
                options={[
                  { value: "square", label: "Square (1:1)" },
                  { value: "story", label: "Story (9:16)" },
                ]}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted-foreground">Theme</span>
              <SegmentedControl
                ariaLabel="Card theme"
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
              aria-label={`Recap preview for ${recapData.periodLabel}`}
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
