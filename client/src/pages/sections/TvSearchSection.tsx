import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { searchTv } from "@/api/search"
import type { ExpandableChildrenProps } from "@/components/media-view/ExpandableChildren"
import { ResultCard, ResultList } from "@/components/search/ResultList"
import { SearchPageShell } from "@/components/search/SearchPageShell"
import { SearchHeader } from "@/components/search/SearchHeader"
import { SearchResults } from "@/components/search/SearchResults"
import { YearInput } from "@/components/search/SearchControls"
import { useHideLogged } from "@/hooks/useHideLogged"
import { useProviderSearch } from "@/hooks/useProviderSearch"
import { useSearchLogging } from "@/hooks/useSearchLogging"
import { useStoredView } from "@/hooks/useStoredView"
import { findLogForResult, isResultLogged } from "@/lib/utils"
import { tmdbIdOf } from "@/lib/resultView"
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
  const tmdbId = tmdbIdOf(show)

  const {
    data: seasonsData,
    isLoading: seasonsLoading,
    error: seasonsError,
    refetch: refetchSeasons,
  } = useQuery({
    ...fetchTvSeasonsQueryOptions(tmdbId ?? 0),
    ...SEARCH_QUERY_OPTIONS,
    enabled: expanded && tmdbId != null,
  })

  const seasons = seasonsData?.seasons ?? []

  const expand: Omit<ExpandableChildrenProps, "variant"> = {
    expanded,
    onToggle: () => setExpanded((prev) => !prev),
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

  return (
    <ResultCard
      view={view}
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
        <ResultList
          results={search.visibleResults}
          view={view}
          renderItem={(show, v) => (
            <TvShowItem
              key={show.sourceId}
              show={show}
              view={v}
              logs={search.logs}
              entryCount={entryCountFor(show)}
              onLog={handleLog}
            />
          )}
        />
      </SearchResults>

      {dialog}
    </SearchPageShell>
  )
}

export default TvSearchSection
