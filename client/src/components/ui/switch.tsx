import { cn } from "@/lib/utils"

export interface SwitchProps {
  id?: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  "aria-label"?: string
  size?: "sm" | "md"
  className?: string
}

export function Switch({
  id,
  checked,
  onCheckedChange,
  "aria-label": ariaLabel,
  size = "md",
  className,
}: SwitchProps) {
  const isSm = size === "sm"

  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex shrink-0 cursor-pointer items-center rounded-full border border-border-strong transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        isSm
          ? "h-5 w-9 focus-visible:ring-offset-background"
          : "h-6 w-11 focus-visible:ring-offset-card",
        checked ? "bg-primary border-primary" : "bg-muted",
        className
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none block rounded-full bg-card shadow-xs transition-transform",
          isSm ? "size-3.5" : "size-4",
          checked ? (isSm ? "translate-x-4" : "translate-x-5") : "translate-x-0.5"
        )}
      />
    </button>
  )
}
