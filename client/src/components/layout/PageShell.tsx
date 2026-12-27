import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { useMobileScrollChrome } from "@/components/layout/MobileScrollChromeContext"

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
  const { chromeHidden, onContentScroll, showChrome } = useMobileScrollChrome()

  return (
    <div className={cn("relative flex h-full flex-col overflow-hidden", className)}>
      {backdrop}
      <div
        onFocusCapture={() => showChrome?.()}
        className={cn(
          "grid shrink-0 transition-[grid-template-rows,opacity] duration-200 motion-reduce:transition-none",
          chromeHidden ? "grid-rows-[0fr] opacity-0 pointer-events-none" : "grid-rows-[1fr] opacity-100",
        )}
      >
        <div className="overflow-hidden">
          <div className="relative w-full px-4 sm:px-6 pt-4 sm:pt-6 pb-4">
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
          </div>
        </div>
      </div>

      <div
        onScroll={
          onContentScroll
            ? (e) =>
                onContentScroll({
                  scrollTop: e.currentTarget.scrollTop,
                  scrollHeight: e.currentTarget.scrollHeight,
                  clientHeight: e.currentTarget.clientHeight,
                })
            : undefined
        }
        className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))]", contentClassName)}
      >
        {children}
      </div>
    </div>
  )
}
