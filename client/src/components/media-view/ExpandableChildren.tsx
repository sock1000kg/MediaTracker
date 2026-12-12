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
  controlsId?: string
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
  controlsId,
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
  const generatedId = useId()
  const panelId = controlsId ?? generatedId

  if (variant === "tile") {
    return (
      <div className="mt-1">
        <Button
          size="sm"
          variant="outline"
          aria-expanded={expanded}
          aria-controls={controlsId}
          onClick={onToggle}
          className="w-full text-xs h-6 px-1 flex items-center justify-between"
        >
          <span className="truncate">{tileLabel}</span>
          {expanded ? <ChevronUp className="size-3 shrink-0" /> : <ChevronDown className="size-3 shrink-0" />}
        </Button>
        {expanded && (
          <div id={controlsId} className="mt-2 border-t border-border pt-1 flex flex-col gap-1">
            {isLoading && <p className="text-[11px] text-muted-foreground animate-pulse">Loading...</p>}
            {errorMessage && (
              <div className="flex items-center justify-between gap-1 text-[11px] text-muted-foreground">
                <span>{errorMessage}</span>
                {onRetry && (
                  <button type="button" onClick={onRetry} className="text-link hover:underline shrink-0">
                    Retry
                  </button>
                )}
              </div>
            )}
            {!isLoading && emptyMessage && (
              <p className="text-[11px] text-muted-foreground">{emptyMessage}</p>
            )}
            {!isLoading && items.length > 0 && (
              <ul className="flex flex-col divide-y divide-border/30">
                {items.map((item) => {
                  const childRating = displayRating(item.rating)
                  const pos = showPosition && item.position != null ? `${item.position}. ` : ""
                  return (
                    <li key={item.id} className="flex items-center justify-between py-1 text-[11px]">
                      <span className="truncate mr-1 font-medium" title={item.title}>
                        {pos}{item.title}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="tabular-nums text-muted-foreground">{childRating.text}</span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-5 px-1 text-[10px]"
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
        )}
      </div>
    )
  }

  return (
    <>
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

      {expanded && (
        <div id={panelId} className="mt-2 border-t border-border pt-2 flex flex-col gap-1">
          {isLoading && <p className="text-xs text-muted-foreground animate-pulse">Loading...</p>}
          {errorMessage && (
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{errorMessage}</span>
              {onRetry && (
                <button type="button" onClick={onRetry} className="text-link hover:underline shrink-0">
                  Retry
                </button>
              )}
            </div>
          )}
          {!isLoading && emptyMessage && (
            <p className="text-xs text-muted-foreground">{emptyMessage}</p>
          )}
          {!isLoading && items.length > 0 && (
            <ul className="flex flex-col divide-y divide-border/40">
              {items.map((item) => {
                const childRating = displayRating(item.rating)
                const pos = showPosition && item.position != null ? `${item.position}. ` : ""
                return (
                  <li key={item.id} className="flex items-center justify-between py-1 text-xs">
                    <span className="font-medium truncate mr-2">
                      {pos}{item.title}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="tabular-nums text-muted-foreground" aria-label={childRating.label}>
                        {childRating.text}
                        {childRating.text !== "–" && <span className="text-[10px]">/100</span>}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-xs"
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
      )}
    </>
  )
}
