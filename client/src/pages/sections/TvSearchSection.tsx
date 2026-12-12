import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { searchTv } from "@/api/search"
import type { ExpandableChildrenProps } from "@/components/media-view/ExpandableChildren"
import { ResultTile } from "@/components/search/ResultTile"
import { ResultRow } from "@/components/search/ResultRow"
import { SearchPageShell } from "@/components/search/SearchPageShell"
import { SearchHeader } from "@/components/search/SearchHeader"
import { SearchResults } from "@/components/search/SearchResults"
import { YearInput } from "@/components/search/SearchControls"
import { useHideLogged } from "@/hooks/useHideLogged"
import { useProviderSearch } from "@/hooks/useProviderSearch"
import { useSearchLogging } from "@/hooks/useSearchLogging"
import { useStoredView } from "@/hooks/useStoredView"
import { findLogForResult, isResultLogged } from "@/lib/utils"
import { SEARCH_QUERY_OPTIONS, parseYear } from "@/lib/searchQuery"
import { CLIENT_PROVIDERS } from "@/lib/providers"
import type { Log } from "@/types/mainTypes"
import type { TvResult, TvSeasonResult } from "@/types/search"
import { fetchTvSeasonsQueryOptions } from "@/queryOptions/fetchTvSeasonsQueryOptions"
import { searchQueryKeys } from "@/queryOptions/searchQueryKeys"

interface TvShowItemProps {
  show: TvResult
  view: "list" | "grid"
  logs: Log[]
  entryCount?: number
  onLog: (item: TvResult | TvSeasonResult, parent?: TvResult) => void
}

function TvShowItem({ show, view, logs, entryCount = 0, onLog }: TvShowItemProps) {
  const [expanded, setExpanded] = useState(false)
  const isShowLogged = isResultLogged(logs, show)
  const tmdbExt = show.externalIds?.find((e) => e.provider === "tmdb")?.id
  const tmdbId = tmdbExt
    ? Number(tmdbExt)
    : ((show.details as Record<string, unknown> | undefined)?.tmdbId as number | undefined) ??
      Number(show.sourceId.replace(/^tv:/, ""))
  const seasonsId = `tv-seasons-${tmdbId}`

  const {
    data: seasonsData,
    isLoading: seasonsLoading,
    error: seasonsError,
    refetch: refetchSeasons,
  } = useQuery({
    ...fetchTvSeasonsQueryOptions(tmdbId),
    ...SEARCH_QUERY_OPTIONS,
    enabled: expanded && !Number.isNaN(tmdbId),
  })

  const seasons = seasonsData?.seasons ?? []

  const expand: Omit<ExpandableChildrenProps, "variant"> = {
    expanded,
    onToggle: () => setExpanded((prev) => !prev),
    controlsId: seasonsId,
    tileLabel: "Seasons",
    rowNoun: "seasons",
    showPosition: false,
    isLoading: seasonsLoading,
    errorMessage: seasonsError ? "Failed to load seasons." : null,
    onRetry: () => {
      void refetchSeasons()
    },
    emptyMessage: !seasonsLoading && !seasonsError && seasons.length === 0 ? "No seasons found." : null,
    items: seasons.map((season) => {
      const seasonLog = findLogForResult(logs, season)
      const isLogged = Boolean(seasonLog || season.inLibrary)
      return {
        id: season.sourceId,
        title: season.title.replace(/^[^:]+:\s*/, ""),
        rating: seasonLog?.rating ?? null,
        isLogged,
        actionAriaLabel: isLogged ? undefined : "Log season",
        onAction: () => onLog(season, show),
      }
    }),
  }

  if (view === "grid") {
    return (
      <ResultTile
        result={show}
        kind="tv"
        isLogged={isShowLogged}
        entryCount={entryCount}
        onLog={() => onLog(show)}
        logAriaLabel={isShowLogged ? undefined : "Log show"}
        expand={expand}
      />
    )
  }

  return (
    <ResultRow
      result={show}
      kind="tv"
      isLogged={isShowLogged}
      entryCount={entryCount}
      onLog={() => onLog(show)}
      logAriaLabel={isShowLogged ? undefined : "Log show"}
      expand={expand}
    />
  )
}

export function TvSearchSection() {
  const [inputValue, setInputValue] = useState("")
  const [query, setQuery] = useState("")
  const [yearInput, setYearInput] = useState("")
  const [year, setYear] = useState("")

  const [view, setView] = useStoredView("search.view.tv")
  const [hideLogged, toggleHideLogged] = useHideLogged("tv")

  const search = useProviderSearch<TvResult>({
    queryKey: searchQueryKeys.tv(query, year),
    query,
    fetchPage: (page) => searchTv(query, page, { year: year ? Number(year) : undefined }),
    hideLogged,
  })
  const { openLog, dialog, entryCountFor } = useSearchLogging<TvResult | TvSeasonResult>(search.logs)

  const handleSearch = () => {
    if (!inputValue.trim()) return
    setQuery(inputValue.trim())
    setYear(parseYear(yearInput))
  }

  const handleLog = (item: TvResult | TvSeasonResult, parent?: TvResult) => openLog(item, { parent })

  const showItems = search.visibleResults.map((show) => (
    <TvShowItem
      key={show.sourceId}
      show={show}
      view={view}
      logs={search.logs}
      entryCount={entryCountFor(show)}
      onLog={handleLog}
    />
  ))

  return (
    <SearchPageShell page="tv">
      <SearchHeader
        title="TV search"
        attribution={CLIENT_PROVIDERS.tmdb.attribution}
        value={inputValue}
        onChange={setInputValue}
        onSearch={handleSearch}
        busy={search.busy}
      >
        <YearInput value={yearInput} onChange={setYearInput} onSearch={handleSearch} />
      </SearchHeader>

      <SearchResults query={query} search={search} hideLogged={hideLogged} onToggleHideLogged={toggleHideLogged} view={view} onView={setView}>
        {view === "grid" ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-5 gap-y-7">
            {showItems}
          </ul>
        ) : (
          <ul className="flex flex-col gap-3">{showItems}</ul>
        )}
      </SearchResults>

      {dialog}
    </SearchPageShell>
  )
}

export default TvSearchSection
