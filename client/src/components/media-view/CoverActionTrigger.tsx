import { forwardRef, type ComponentPropsWithoutRef, type ReactNode } from "react"
import { MoreHorizontal } from "lucide-react"
import { cn } from "@/lib/utils"

interface CoverActionTriggerProps extends Omit<ComponentPropsWithoutRef<"button">, "children"> {
  label: string
  size: "row" | "tile"
  children: ReactNode
}

export const CoverActionTrigger = forwardRef<HTMLButtonElement, CoverActionTriggerProps>(
  function CoverActionTrigger({ label, size, children, className, type = "button", ...props }, ref) {
    return (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        className={cn(
          "group relative block overflow-hidden rounded-md p-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          size === "row" ? "flex-none" : "w-full",
          className
        )}
        {...props}
      >
        {children}
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-md bg-black/45 text-white opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 group-data-[state=open]:opacity-100">
          <MoreHorizontal className="size-6 drop-shadow" aria-hidden="true" />
        </span>
        <span className="pointer-events-none absolute bottom-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-[2px] transition-opacity duration-150 sm:hidden [@media(hover:none)]:flex group-hover:opacity-0 group-focus-visible:opacity-0 group-data-[state=open]:opacity-0">
          <MoreHorizontal className="size-3.5" aria-hidden="true" />
        </span>
      </button>
    )
  }
)
