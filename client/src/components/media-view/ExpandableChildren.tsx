import { useId } from "react"
import { ChevronDown, ChevronRight, ChevronUp } from "lucide-react"
import { displayRating } from "@/lib/logView"
import { Button } from "@/components/ui/button"

export interface ExpandableChildRow {
  id: string
  /** Display title (prefix already stripped for seasons). */
  title: string
  /** Track number (shown as "1. " when showPosition is true). */
  position?: number | null
  /** Rating 0–100 if logged, else null/undefined. */
  rating?: number | null
  /** Whether the user has logged this child item. */
  isLogged: boolean
  /** Optional explicit label override for the action button (e.g. "Edit"). */
  actionLabel?: string
  /** Accessible label override for the action button (e.g. "Log season"). */
  actionAriaLabel?: string
  onAction: () => void
}

export interface ExpandableChildrenProps {
  variant: "tile" | "row"
  expanded: boolean
  onToggle: () => void
  /** Tile toggle label (e.g. "Tracks", "Seasons", or summary line). */
  tileLabel: string
  /** Row toggle noun ("tracks" or "seasons") and optional short summary. */
  rowNoun: "tracks" | "seasons"
  rowSummary?: string | null
  showPosition?: boolean
  isLoading: boolean
  errorMessage?: string | null
  onRetry?: () => void
  emptyMessage?: string | null
  items: ExpandableChildRow[]
}

export function ExpandableChildren({
  variant,
  expanded,
  onToggle,
  tileLabel,
  rowNoun,
  rowSummary,
  showPosition = false,
  isLoading,
  errorMessage,
  onRetry,
  emptyMessage,
  items,
}: ExpandableChildrenProps) {
  const panelId = useId()
  const isTile = variant === "tile"
  const textSize = isTile ? "text-[11px]" : "text-xs"

  const panel = expanded && (
    <div id={panelId} className="expand-panel mt-2">
      <div className={`min-w-0 border-t border-border ${isTile ? "pt-1" : "pt-2"} flex flex-col gap-1`}>
        {isLoading && <p className={`${textSize} text-muted-foreground animate-pulse`}>Loading...</p>}
        {errorMessage && (
          <div className={`flex items-center justify-between ${isTile ? "gap-1" : "gap-2"} ${textSize} text-muted-foreground`}>
            <span>{errorMessage}</span>
            {onRetry && (
              <button type="button" onClick={onRetry} className="text-link hover:underline shrink-0">
                Retry
              </button>
            )}
          </div>
        )}
        {!isLoading && emptyMessage && (
          <p className={`${textSize} text-muted-foreground`}>{emptyMessage}</p>
        )}
        {!isLoading && items.length > 0 && (
          <ul className={`flex flex-col divide-y ${isTile ? "divide-border/30" : "divide-border/40"}`}>
            {items.map((item) => {
              const childRating = displayRating(item.rating)
              const pos = showPosition && item.position != null ? `${item.position}. ` : ""
              return (
                <li key={item.id} className={`flex items-center justify-between py-1 ${textSize}`}>
                  <span className={`truncate font-medium ${isTile ? "mr-1" : "mr-2"}`} title={item.title}>
                    {pos}{item.title}
                  </span>
                  <div className={`flex items-center shrink-0 ${isTile ? "gap-1" : "gap-2"}`}>
                    <span className="tabular-nums text-muted-foreground" aria-label={isTile ? undefined : childRating.label}>
                      {childRating.text}
                      {!isTile && childRating.text !== "–" && <span className="text-[10px]">/100</span>}
                    </span>
                    <Button
                      size="sm"
                      variant="ghost"
                      className={isTile ? "h-6 px-1.5 text-xs" : "h-6 px-2 text-xs"}
                      aria-label={item.actionAriaLabel}
                      onClick={item.onAction}
                    >
                      {item.actionLabel ?? (item.isLogged ? "Edit" : "+ Log")}
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )

  if (isTile) {
    return (
      <div className="mt-1">
        <Button
          size="sm"
          variant="outline"
          aria-expanded={expanded}
          aria-controls={panelId}
          onClick={onToggle}
          className="w-full text-xs h-6 px-1 flex items-center justify-between"
        >
          <span className="truncate">{tileLabel}</span>
          {expanded ? <ChevronUp className="size-3 shrink-0" /> : <ChevronDown className="size-3 shrink-0" />}
        </Button>
        {panel}
      </div>
    )
  }

  return (
    <div>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={onToggle}
        className="mt-1 -ml-1 inline-flex items-center gap-1 rounded px-1 py-0.5 text-xs font-medium text-link hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRight
          className={`size-3.5 shrink-0 motion-safe:transition-transform ${expanded ? "rotate-90" : ""}`}
          aria-hidden="true"
        />
        {expanded ? "Hide" : "Show"} {rowNoun}
        {rowSummary && <span className="font-normal text-muted-foreground">· {rowSummary}</span>}
      </button>
      {panel}
    </div>
  )
}
