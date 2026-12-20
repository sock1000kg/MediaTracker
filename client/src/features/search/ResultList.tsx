import type { ReactNode } from "react"
import { ResultRow } from "./ResultRow"
import { ResultTile } from "./ResultTile"
import type { ExpandableChildrenProps } from "@/components/media-view/ExpandableChildren"
import type { View } from "@/components/media-view/ViewControls"
import type { ResultKind, SearchResult } from "@/lib/resultView"

export interface ResultCardProps {
  view: View
  result: SearchResult
  kind: ResultKind
  isLogged: boolean
  entryCount?: number
  onLog: () => void
  logAriaLabel?: string
  expand?: Omit<ExpandableChildrenProps, "variant">
}

export function ResultCard({ view, ...props }: ResultCardProps) {
  return view === "grid" ? <ResultTile {...props} /> : <ResultRow {...props} />
}

type ResultListProps<T extends SearchResult> =
  | {
      results: T[]
      view: View
      renderItem: (r: T, view: View) => ReactNode
    }
  | {
      results: T[]
      view: View
      renderItem?: undefined
      /** Kind per result (anime and manga share a page). */
      kindOf: (r: T) => ResultKind
      isLogged: (r: T) => boolean
      onLog: (r: T) => void
      /** Entries in the user's log of a result (0 when unlogged). */
      entryCount?: (r: T) => number
    }

/** The results as a row list or a tile grid. */
export function ResultList<T extends SearchResult>(props: ResultListProps<T>) {
  const { results, view } = props
  const className =
    view === "grid"
      ? "grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-5 gap-y-7"
      : "flex flex-col gap-3"

  return (
    <ul className={className}>
      {props.renderItem
        ? results.map((r) => props.renderItem(r, view))
        : results.map((r) => (
            <ResultCard
              key={r.sourceId}
              view={view}
              result={r}
              kind={props.kindOf(r)}
              isLogged={props.isLogged(r)}
              entryCount={props.entryCount?.(r) ?? 0}
              onLog={() => props.onLog(r)}
            />
          ))}
    </ul>
  )
}
