/**
 * Renders user #tags and provider category pills on log and media cards.
 *
 * User tags always display in full. Provider categories obey the hideCategories
 * preference and cap at 3 visible pills with an inline +N toggle.
 */
import { useState } from "react"
import { cn } from "@/lib/utils"

export const MAX_VISIBLE_CATEGORIES = 3

interface CategoryChipsProps {
  tags?: Array<{ id: string; name: string }>
  categories: string[]
  hideCategories?: boolean
  onTagClick?: (tagName: string) => void
  maxCategories?: number
  className?: string
  /** Compact pill sizing for dense grid tiles. */
  compact?: boolean
}

export function CategoryChips({
  tags = [],
  categories,
  hideCategories = false,
  onTagClick,
  maxCategories = MAX_VISIBLE_CATEGORIES,
  className,
  compact = false,
}: CategoryChipsProps) {
  const [expanded, setExpanded] = useState(false)
  const visibleCategories = hideCategories ? [] : categories

  if (tags.length === 0 && visibleCategories.length === 0) {
    return null
  }

  const hasOverflow = visibleCategories.length > maxCategories
  const hiddenCount = visibleCategories.length - maxCategories
  const shownCategories = hasOverflow && !expanded
    ? visibleCategories.slice(0, maxCategories)
    : visibleCategories
  const sizeClass = compact ? "text-[0.7rem] px-1.5 py-0.5" : undefined

  return (
    <div className={cn("flex flex-wrap gap-1", className)}>
      {tags.map((tag) => (
        <button
          key={tag.id}
          type="button"
          className={cn("user-tag", sizeClass)}
          onClick={() => onTagClick?.(tag.name)}
          aria-label={`Filter by tag #${tag.name}`}
        >
          #{tag.name}
        </button>
      ))}
      {shownCategories.map((cat) => (
        <span key={cat} className={cn("tag", sizeClass)}>
          {cat}
        </span>
      ))}
      {hasOverflow && (
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={expanded ? "Show fewer categories" : `Show ${hiddenCount} more categories`}
          onClick={() => setExpanded((prev) => !prev)}
          className={cn(
            "tag cursor-pointer text-muted-foreground hover:text-foreground transition-colors",
            sizeClass,
          )}
        >
          {expanded ? "Show less" : `+${hiddenCount}`}
        </button>
      )}
    </div>
  )
}
