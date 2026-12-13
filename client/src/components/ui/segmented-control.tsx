import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { cn } from "@/lib/utils"

export interface SegmentedOption<T extends string> {
  value: T
  label: ReactNode
  ariaLabel?: string
  id?: string
  ariaControls?: string
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentedOption<T>[]
  value: T
  onChange: (value: T) => void
  role?: "group" | "tablist"
  ariaLabel?: string
  ariaLabelledBy?: string
  tone?: "primary" | "card" | "secondary"
  size?: "sm" | "icon"
  className?: string
}

interface IndicatorRect {
  left: number
  top: number
  width: number
  height: number
}

/** Pill-style segmented control with a sliding active indicator and reduced-motion support. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  role = "group",
  ariaLabel,
  ariaLabelledBy,
  tone = "primary",
  size = "sm",
  className,
}: SegmentedControlProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRefs = useRef(new Map<T, HTMLButtonElement>())
  const hasMeasuredRef = useRef(false)
  const [rect, setRect] = useState<IndicatorRect>({ left: 0, top: 0, width: 0, height: 0 })

  const measure = useCallback(() => {
    const activeEl = buttonRefs.current.get(value)
    if (!activeEl) return
    const next: IndicatorRect = {
      left: activeEl.offsetLeft,
      top: activeEl.offsetTop,
      width: activeEl.offsetWidth,
      height: activeEl.offsetHeight,
    }
    setRect((prev) =>
      prev.left === next.left &&
      prev.top === next.top &&
      prev.width === next.width &&
      prev.height === next.height
        ? prev
        : next,
    )
    if (next.width > 0) {
      hasMeasuredRef.current = true
    }
  }, [value])

  useLayoutEffect(() => {
    measure()
    const container = containerRef.current
    if (!container || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(() => measure())
    observer.observe(container)
    return () => observer.disconnect()
  }, [measure, options])

  const hasIndicator = rect.width > 0

  return (
    <div
      ref={containerRef}
      role={role}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      className={cn(
        "relative inline-flex w-fit max-w-full flex-wrap items-center rounded-full border border-border bg-background p-1 gap-0.5",
        className,
      )}
    >
      {hasIndicator && (
        <span
          aria-hidden="true"
          style={{
            transform: `translate3d(${rect.left}px, ${rect.top}px, 0)`,
            width: rect.width,
            height: rect.height,
          }}
          className={cn(
            "pointer-events-none absolute top-0 left-0 z-0 rounded-full shadow-xs",
            tone === "primary"
              ? "bg-primary"
              : tone === "secondary"
                ? "bg-secondary"
                : "bg-card",
            hasMeasuredRef.current &&
              "transition-[transform,width,height] duration-200 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
          )}
        />
      )}
      {options.map((opt, idx) => {
        const active = opt.value === value
        const handleKeyDown =
          role === "tablist" && options.length > 0
            ? (e: KeyboardEvent<HTMLButtonElement>) => {
                let next = -1
                if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                  e.preventDefault()
                  next = (idx + 1) % options.length
                } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                  e.preventDefault()
                  next = (idx - 1 + options.length) % options.length
                } else if (e.key === "Home") {
                  e.preventDefault()
                  next = 0
                } else if (e.key === "End") {
                  e.preventDefault()
                  next = options.length - 1
                }
                if (next !== -1) {
                  const target = options[next]
                  onChange(target.value)
                  buttonRefs.current.get(target.value)?.focus()
                }
              }
            : undefined

        const tabProps =
          role === "tablist"
            ? {
                role: "tab" as const,
                "aria-selected": active,
                tabIndex: active ? 0 : -1,
                id: opt.id,
                "aria-controls": opt.ariaControls,
                onKeyDown: handleKeyDown,
              }
            : {
                "aria-pressed": active,
              }

        const activeTextClass =
          tone === "primary" ? "text-primary-foreground" : "text-foreground"
        const fallbackBgClass = !hasIndicator && active
          ? tone === "primary"
            ? "bg-primary shadow-xs"
            : tone === "secondary"
              ? "bg-secondary shadow-xs"
              : "bg-card shadow-xs"
          : undefined

        return (
          <button
            key={opt.value}
            ref={(el) => {
              if (el) buttonRefs.current.set(opt.value, el)
              else buttonRefs.current.delete(opt.value)
            }}
            type="button"
            aria-label={opt.ariaLabel}
            onClick={() => onChange(opt.value)}
            {...tabProps}
            className={cn(
              "relative z-10 cursor-pointer rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              size === "icon"
                ? "flex size-8 items-center justify-center"
                : "px-3 py-1 text-xs font-medium",
              active ? activeTextClass : "text-muted-foreground hover:text-foreground",
              fallbackBgClass,
            )}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}
