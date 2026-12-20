import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

interface QueryErrorNoticeProps {
  message: string
  onRetry?: () => void
  isRetrying?: boolean
  stale?: boolean
  className?: string
}

export function QueryErrorNotice({
  message,
  onRetry,
  isRetrying = false,
  stale = false,
  className,
}: QueryErrorNoticeProps) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive",
        className,
      )}
    >
      <span>
        {stale ? `Couldn't refresh — showing cached data. ${message}` : message}
      </span>
      {onRetry && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          disabled={isRetrying}
          className="shrink-0"
        >
          {isRetrying ? "Retrying…" : "Retry"}
        </Button>
      )}
    </div>
  )
}
