import { useState } from "react"
import { searchMovies } from "@/api/search"
import { SearchPageShell } from "./SearchPageShell"
import { SearchHeader } from "./SearchHeader"
import { SearchResults } from "./SearchResults"
import { YearInput } from "./SearchControls"
import { ResultList } from "./ResultList"
import { useUrlSearchQuery } from "./useUrlSearchQuery"
import { useHideLogged } from "@/hooks/useHideLogged"
import { useProviderSearch } from "@/hooks/useProviderSearch"
import { useSearchLogging } from "@/hooks/useSearchLogging"
import { useStoredView } from "@/hooks/useStoredView"
import { isResultLogged } from "@/lib/utils"
import { parseYear } from "@/lib/searchQuery"
import { CLIENT_PROVIDERS } from "@/lib/providers"
import type { MovieResult } from "@/types/search"
import { searchQueryKeys } from "@/queryOptions/searchQueryKeys"

export function MovieSearchSection() {
  const { inputValue, setInputValue, query, submitQuery } = useUrlSearchQuery()
  const [yearInput, setYearInput] = useState("")
  const [year, setYear] = useState("")

  const [view, setView] = useStoredView("search.view.movies")
  const [hideLogged, toggleHideLogged] = useHideLogged("movies")

  const search = useProviderSearch<MovieResult>({
    queryKey: searchQueryKeys.movies(query, year),
    query,
    fetchPage: (page, signal) => searchMovies(query, page, { year: year ? Number(year) : undefined }, signal),
    hideLogged,
  })
  const { openLog, dialog, entryCountFor } = useSearchLogging<MovieResult>(search.logs)

  const handleSearch = () => {
    if (!inputValue.trim()) return
    submitQuery()
    setYear(parseYear(yearInput))
  }

  return (
    <SearchPageShell page="movies">
      <SearchHeader
        title="Movie search"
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
          kindOf={() => "movie"}
          isLogged={(item) => isResultLogged(search.logs, item)}
          onLog={(item) => openLog(item)}
          entryCount={(item) => entryCountFor(item)}
        />
      </SearchResults>

      {dialog}
    </SearchPageShell>
  )
}

export default MovieSearchSection
