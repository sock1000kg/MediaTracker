import { useEffect, useRef, useState, type ReactNode, type UIEvent } from "react"
import { cn } from "@/lib/utils"
import { useIsDesktop } from "@/hooks/useIsDesktop"
import { nextStickyHeaderHidden, type StickyHeaderState } from "./stickyHeaderScroll"

export interface PageShellProps {
  title: ReactNode
  back?: ReactNode
  actions?: ReactNode
  controls?: ReactNode
  backdrop?: ReactNode
  children: ReactNode
  className?: string
  contentClassName?: string
}

export function PageShell({
  title,
  back,
  actions,
  controls,
  backdrop,
  children,
  className,
  contentClassName,
}: PageShellProps) {
  const isDesktop = useIsDesktop()
  const [hidden, setHidden] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const headerRef = useRef<HTMLDivElement | null>(null)
  const scrollStateRef = useRef<StickyHeaderState>({ hidden: false, anchor: 0 })

  useEffect(() => {
    if (isDesktop) {
      scrollStateRef.current = { hidden: false, anchor: 0 }
      setHidden(false)
      setScrolled(false)
    }
  }, [isDesktop])

  const handleMobileScroll = (e: UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget
    const maxScrollTop = Math.max(0, scrollHeight - clientHeight)
    const headerHeight = headerRef.current?.offsetHeight ?? 0
    const next = nextStickyHeaderHidden(scrollStateRef.current, scrollTop, maxScrollTop, headerHeight)
    scrollStateRef.current = next
    setHidden((prev) => (prev === next.hidden ? prev : next.hidden))
    const nextScrolled = scrollTop > 4
    setScrolled((prev) => (prev === nextScrolled ? prev : nextScrolled))
  }

  const headerInner = (
    <div className="flex flex-col gap-4">
      {back && <div>{back}</div>}
      <div className="flex flex-wrap items-center justify-between gap-4">
        {typeof title === "string" ? (
          <h1 className="font-display text-3xl sm:text-4xl font-semibold">{title}</h1>
        ) : (
          title
        )}
        {actions && (
          <div className="flex flex-wrap items-center gap-2">
            {actions}
          </div>
        )}
      </div>
      {controls && <div className="w-full">{controls}</div>}
    </div>
  )

  return (
    <div className={cn("relative flex h-full flex-col overflow-hidden", className)}>
      {backdrop}
      {isDesktop ? (
        <>
          <div className="relative w-full shrink-0 px-4 sm:px-6 pt-4 sm:pt-6 pb-4">
            {headerInner}
          </div>
          <div
            className={cn(
              "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))]",
              contentClassName,
            )}
          >
            {children}
          </div>
        </>
      ) : (
        <div
          onScroll={handleMobileScroll}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))]"
        >
          <div
            ref={headerRef}
            onFocusCapture={() => {
              scrollStateRef.current = { hidden: false, anchor: scrollStateRef.current.anchor }
              setHidden(false)
            }}
            className={cn(
              "sticky top-0 z-20 px-4 sm:px-6 pt-4 pb-4 transition-transform duration-200 motion-reduce:transition-none",
              scrolled && "bg-background/95 backdrop-blur-sm border-b border-border/60",
              hidden ? "-translate-y-full pointer-events-none" : "translate-y-0",
            )}
          >
            {headerInner}
          </div>
          <div className={cn("px-4 sm:px-6", contentClassName)}>{children}</div>
        </div>
      )}
    </div>
  )
}
