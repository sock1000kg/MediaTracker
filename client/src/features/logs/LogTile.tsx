import { useState } from "react"
import type { Log } from "@/types/mainTypes"
import { coverAspect, displayRating, formatLogDate, statusLabel } from "@/lib/logView"
import { Cover } from "@/components/media-view/Cover"
import { TileShell } from "@/components/media-view/TileShell"
import { ExpandableChildren } from "@/components/media-view/ExpandableChildren"
import { useExpandedChildren } from "@/hooks/useExpandedChildren"
import { newestEntry, entryDate } from "@/lib/logEntries"
import { LogActions } from "./LogActions"
import { LetterChip } from "@/features/letters"

interface LogTileProps {
  log: Log
  onEdit: (log: Log) => void
  onDelete: (log: Log) => void
  onTagClick?: (tag: string) => void
  badge?: React.ReactNode
  extraActions?: React.ReactNode
  extraMenuItems?: React.ReactNode
  childrenLogs?: Log[]
  hideCategories?: boolean
  /** Opens the edit dialog on a new entry. */
}

export function LogTile({ log, onEdit, onDelete, onTagClick, badge, extraActions, extraMenuItems, childrenLogs, hideCategories = false }: LogTileProps) {
  const [expanded, setExpanded] = useState(false)
  const { media } = log
  const userTags = log.tags ?? []
  const categories = media.genres ?? (Array.isArray(media.details?.categories) ? (media.details.categories as string[]) : [])
  const visibleCategories = hideCategories ? [] : categories
  const rating = displayRating(log.rating)
  const status = statusLabel(log.status)
  const newest = newestEntry(log.entries)
  const shownDate = (newest && entryDate(newest)) || log.logged_at
  const byline = [media.mediaType?.name, media.creator].filter(Boolean).join(" · ")

  const childSummary = media.childSummary
  const isMusic = media.mediaType?.name?.toLowerCase() === "music"
  const unit = isMusic
    ? (childSummary?.rated === 1 ? "track" : "tracks")
    : (childSummary?.rated === 1 ? "season" : "seasons")
  const avgStr = displayRating(childSummary?.avgRating).text
  const summaryLine = childSummary != null && childSummary.rated > 0
    ? `${childSummary.rated} ${unit} rated · avg ${avgStr}`
    : null

  const isChild = Boolean(media.parentId || media.subtype === "track" || media.subtype === "season")
  const parentTitle = (typeof media.parent?.title === "string" && media.parent.title.trim())
    || (typeof media.details?.album === "string" && (media.details.album as string).trim())
    || (typeof media.details?.showTitle === "string" && (media.details.showTitle as string).trim())
    || null
  const fromSubtitle = isChild && parentTitle ? `from ${parentTitle}` : null

  const {
    items: children,
    isLoading: childrenLoading,
    errorNote,
    emptyMessage,
    retry,
    handleEditItem,
    dialog,
    isMusicAlbum,
    isTvShow,
  } = useExpandedChildren({ log, expanded, childrenLogs })

  // Albums and shows can always be expanded, even before any track or season is rated
  const canExpand = isMusicAlbum || isTvShow || childSummary != null

  return (
    <>
    <TileShell
      cover={
        <LogActions
          log={log}
          onEdit={onEdit}
          onDelete={onDelete}
          extraMenuItems={extraMenuItems}
          cover={<Cover id={media.id} title={media.title} imageUrl={media.imageUrl} aspect={coverAspect(log)} size="tile" />}
          coverSize="tile"
        />
      }
      badge={badge !== undefined ? badge : (status || undefined)}
    >
      <div className="flex items-start justify-between gap-2">
        <h3 className="line-clamp-2 min-w-0 text-sm font-semibold break-words">
          {media.title}
          {log.entryCount > 1 && <span className="ml-1 font-normal text-muted-foreground">({log.entryCount})</span>}
        </h3>
        <span className="font-display tabular-nums text-primary" aria-label={rating.label}>{rating.text}</span>
      </div>
      {fromSubtitle && <p className="truncate text-xs text-muted-foreground">{fromSubtitle}</p>}
      {byline && <p className="truncate text-xs text-muted-foreground">{byline}</p>}

      {(userTags.length > 0 || visibleCategories.length > 0) && (
        <div className="flex flex-wrap gap-1 mt-1">
          {userTags.map((tag) => (
            <button
              key={tag.id}
              type="button"
              className="user-tag text-[0.7rem] px-1.5 py-0.5"
              onClick={() => onTagClick?.(tag.name)}
              aria-label={`Filter by tag #${tag.name}`}
            >
              #{tag.name}
            </button>
          ))}
          {visibleCategories.map((cat) => (
            <span key={cat} className="tag text-[0.7rem] px-1.5 py-0.5">{cat}</span>
          ))}
        </div>
      )}

      {canExpand && (
        <ExpandableChildren
          variant="tile"
          expanded={expanded}
          onToggle={() => setExpanded(!expanded)}
          tileLabel={summaryLine ?? (isMusic ? "Tracks" : "Seasons")}
          rowNoun={isTvShow ? "seasons" : "tracks"}
          showPosition={!isTvShow}
          isLoading={childrenLoading}
          errorMessage={errorNote}
          onRetry={retry}
          emptyMessage={emptyMessage}
          items={children.map((child) => ({
            id: child.id,
            title: child.title,
            position: child.position,
            rating: child.log?.rating,
            isLogged: Boolean(child.log),
            actionLabel: "Edit",
            onAction: () => handleEditItem(child, onEdit),
          }))}
        />
      )}
      <div className="flex items-center justify-between mt-auto pt-1">
        <p className="text-xs text-muted-foreground">{formatLogDate(shownDate)}</p>
        <div className="flex items-center gap-1">
          <LetterChip log={log} compact />
          {extraActions}
        </div>
      </div>
    </TileShell>
    {dialog}
  </>
  )
}
