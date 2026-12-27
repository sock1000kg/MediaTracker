import { Cover } from "@/components/media-view/Cover"
import { TileShell } from "@/components/media-view/TileShell"
import { ExpandableChildren, type ExpandableChildrenProps } from "@/components/media-view/ExpandableChildren"
import { Button } from "@/components/ui/button"
import { releaseTypeLabel } from "@/lib/musicFormat"
import { loggedLabel, matchedEditionLabel, resultAspect, resultCoverKey, resultKindLabel, resultProviderLabel, resultUrl, type ResultKind, type SearchResult } from "@/lib/resultView"

interface ResultTileProps {
  result: SearchResult
  kind: ResultKind
  isLogged: boolean
  entryCount?: number
  onLog: () => void
  logAriaLabel?: string
  expand?: Omit<ExpandableChildrenProps, "variant">
}

export function ResultTile({ result, kind, isLogged, entryCount = 0, onLog, logAriaLabel, expand }: ResultTileProps) {
  const releaseType = kind === "music" ? releaseTypeLabel(result.details) : null
  const byline = [releaseType ?? resultKindLabel(kind), result.creator].filter(Boolean).join(" · ")
  const editionSubtitle = matchedEditionLabel(result)
  const url = resultUrl(result)

  return (
    <TileShell
      cover={<Cover id={resultCoverKey(result)} title={result.title} imageUrl={result.imageUrl} aspect={resultAspect(kind)} size="tile" />}
      badge={isLogged ? loggedLabel(entryCount) : undefined}
    >
      <h3 className="line-clamp-2 min-w-0 text-sm font-semibold break-words">{result.title}</h3>
      {editionSubtitle && <p className="truncate text-xs text-muted-foreground">{editionSubtitle}</p>}
      <p className="truncate text-xs text-muted-foreground">{byline}</p>
      {expand && <ExpandableChildren variant="tile" {...expand} />}
      <div className="mt-auto flex items-center justify-between gap-2 pt-1">
        {url ? (
          <a href={url} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate text-xs text-link underline-offset-4 hover:underline">
            {resultProviderLabel(kind, result.source)}
          </a>
        ) : <span />}
        <Button size="sm" variant="amber" aria-label={logAriaLabel} onClick={onLog}>{isLogged ? "Edit log" : "+ Log"}</Button>
      </div>
    </TileShell>
  )
}
