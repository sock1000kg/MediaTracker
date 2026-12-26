import { useState } from "react"
import type { Log } from "@/types/mainTypes"
import { formatLogDetails } from "@/lib/logDetails"
import { displayRating, coverAspect, logDateLine } from "@/lib/logView"
import { Cover } from "@/components/media-view/Cover"
import { RowShell } from "@/components/media-view/RowShell"
import { ClampText } from "@/components/media-view/ClampText"
import { ExpandableChildren } from "@/components/media-view/ExpandableChildren"
import { useExpandedChildren } from "@/hooks/useExpandedChildren"
import { LogActions } from "./LogActions"
import { LetterChip } from "@/features/letters"

interface LogRowProps {
  log: Log
  onEdit: (log: Log) => void
  onDelete: (log: Log) => void
  onTagClick?: (tag: string) => void
  leading?: React.ReactNode
  extraActions?: React.ReactNode
  extraMenuItems?: React.ReactNode
  childrenLogs?: Log[]
  hideCategories?: boolean
  /** Opens the edit dialog on a new entry. */
}

export function LogRow({ log, onEdit, onDelete, onTagClick, leading, extraActions, extraMenuItems, childrenLogs, hideCategories = false }: LogRowProps) {
  const [expanded, setExpanded] = useState(false)
  const { media } = log
  const userTags = log.tags ?? []
  const categories = media.genres ?? (Array.isArray(media.details?.categories) ? (media.details.categories as string[]) : [])
  const visibleCategories = hideCategories ? [] : categories
  const metaParts = formatLogDetails(media, log)
  const originalTitle = media.originalTitle ?? (typeof media.details?.originalTitle === "string" ? (media.details.originalTitle as string) : null)
  const isMusic = media.mediaType?.name?.toLowerCase() === "music"
  const byline = [media.creator, media.year].filter(Boolean).join(" · ")
  const rating = displayRating(log.rating)
  const status = logDateLine(log)
  // What the user calls it (or the edition they had); the media title drops to a subtitle when it differs

  const childSummary = media.childSummary
  const unit = isMusic
    ? (childSummary?.rated === 1 ? "track" : "tracks")
    : (childSummary?.rated === 1 ? "season" : "seasons")
  const avgStr = displayRating(childSummary?.avgRating).text
  const summaryLine = childSummary != null && childSummary.rated > 0
    ? `${childSummary.rated} ${unit} rated · avg ${avgStr}`
    : null
  const shortSummary = childSummary != null && childSummary.rated > 0 ? `${childSummary.rated} rated, avg ${avgStr}` : null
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
      <RowShell
      cover={
        leading ? (
          <div className="flex items-center gap-3">
            {leading}
            <LogActions
              log={log}
              onEdit={onEdit}
              onDelete={onDelete}
              extraMenuItems={extraMenuItems}
              cover={<Cover id={media.id} title={media.title} imageUrl={media.imageUrl} aspect={coverAspect(log)} size="row" />}
              coverSize="row"
            />
          </div>
        ) : (
          <LogActions
            log={log}
            onEdit={onEdit}
            onDelete={onDelete}
            extraMenuItems={extraMenuItems}
            cover={<Cover id={media.id} title={media.title} imageUrl={media.imageUrl} aspect={coverAspect(log)} size="row" />}
            coverSize="row"
          />
        )
      }
      aside={
        <>
          <p className="font-display text-xl tabular-nums sm:text-2xl" aria-label={rating.label}>
            {rating.text}
            {rating.text !== "–" && <span className="text-xs text-muted-foreground">/100</span>}
          </p>
          {status && <p className="text-xs text-muted-foreground">{status}</p>}
        </>
      }
      actions={extraActions}
    >
      <div className="flex flex-wrap items-baseline gap-x-2">
        <h3 className="font-display text-lg font-semibold break-words">
          {media.title}
          {log.entryCount > 1 && <span className="ml-1 text-sm font-normal text-muted-foreground">({log.entryCount})</span>}
        </h3>
        {byline && <span className="text-sm text-muted-foreground">{byline}</span>}
        <LetterChip log={log} />
      </div>
      {fromSubtitle && <p className="text-xs text-muted-foreground">{fromSubtitle}</p>}
      {originalTitle && <p className="text-xs text-muted-foreground">{originalTitle}</p>}

      <p className="mt-1 text-xs text-muted-foreground tabular-nums">
        <span className="font-semibold uppercase tracking-wide text-link">{media.mediaType?.name}</span>
        {metaParts.length > 0 && <> · {metaParts.join(" · ")}</>}
      </p>

      <ClampText text={log.notes ?? ""} italic />

      {(userTags.length > 0 || visibleCategories.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-1">
          {userTags.map((tag) => (
            <button
              key={tag.id}
              type="button"
              className="user-tag"
              onClick={() => onTagClick?.(tag.name)}
              aria-label={`Filter by tag #${tag.name}`}
            >
              #{tag.name}
            </button>
          ))}
          {visibleCategories.map((cat) => (
            <span key={cat} className="tag">{cat}</span>
          ))}
        </div>
      )}

      {canExpand ? (
        <ExpandableChildren
          variant="row"
          expanded={expanded}
          onToggle={() => setExpanded(!expanded)}
          tileLabel={summaryLine ?? (isMusic ? "Tracks" : "Seasons")}
          rowNoun={isTvShow ? "seasons" : "tracks"}
          rowSummary={shortSummary}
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
      ) : (
        summaryLine && <p className="mt-1 text-xs text-muted-foreground">{summaryLine}</p>
      )}

    </RowShell>
    {dialog}
  </>
  )
}
