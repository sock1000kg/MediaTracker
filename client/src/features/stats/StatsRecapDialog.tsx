import { useCallback, useEffect, useMemo, useState } from "react"

import { ExportPreviewDialog } from "@/components/dialogs/ExportPreviewDialog"
import { Label } from "@/components/ui/label"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { ExportAspect, ExportCoverFit, ExportTheme } from "@/lib/exportCanvas"
import {
  buildRecapData,
  renderRecapCanvas,
  type MusicSubtypeFilter,
} from "@/lib/recapExport"
import { byType, rangeToString, type StatLog, type StatsRange } from "@/lib/stats"
import { typeLabel } from "@/lib/statsView"

export interface StatsRecapDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  logs: StatLog[]
  range: StatsRange
  defaultType?: string
  username?: string | null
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
  const typesPresent = useMemo(() => byType(logs), [logs])

  const [scope, setScope] = useState<string>(defaultType)
  const [musicSubtype, setMusicSubtype] = useState<MusicSubtypeFilter>("all")
  const [aspect, setAspect] = useState<ExportAspect>("square")
  const [showTitles, setShowTitles] = useState(true)
  const [showRatings, setShowRatings] = useState(true)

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
  }, [open, defaultType, typesPresent])

  const recapData = useMemo(
    () => buildRecapData(logs, range, scope, username, musicSubtype),
    [logs, range, scope, username, musicSubtype],
  )

  const coverItems = useMemo(
    () => recapData.covers.map((c) => ({ id: c.id, imageUrl: c.imageUrl })),
    [recapData.covers],
  )

  const renderCanvas = useCallback(
    (
      canvas: HTMLCanvasElement,
      coversMap: Map<string, HTMLImageElement | null>,
      theme: ExportTheme,
      coverFit: ExportCoverFit,
    ) => {
      renderRecapCanvas(canvas, recapData, coversMap, {
        theme,
        aspect,
        coverFit,
        showTitles,
        showRatings,
      })
    },
    [recapData, aspect, showTitles, showRatings],
  )

  return (
    <ExportPreviewDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Export recap card"
      description={`Preview and download a shareable PNG card for ${recapData.periodLabel}.`}
      canvasAriaLabel={`Recap preview for ${recapData.periodLabel}`}
      themeAriaLabel="Card theme"
      filename={recapFilename(scope, range, aspect, musicSubtype)}
      coverItems={coverItems}
      renderCanvas={renderCanvas}
      controls={
        <>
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
        </>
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
        </fieldset>
      }
    />
  )
}
