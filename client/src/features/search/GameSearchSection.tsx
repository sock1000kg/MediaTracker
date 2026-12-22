import { useState } from "react"
import { searchBoardGames, searchGames } from "@/api/search"
import { SearchPageShell } from "./SearchPageShell"
import { SearchHeader } from "./SearchHeader"
import { SearchResults } from "./SearchResults"
import { FilterSelect } from "./SearchControls"
import { ResultList } from "./ResultList"
import { useUrlSearchQuery } from "./useUrlSearchQuery"
import { useHideLogged } from "@/hooks/useHideLogged"
import { useProviderSearch } from "@/hooks/useProviderSearch"
import { useSearchLogging } from "@/hooks/useSearchLogging"
import { useStoredView } from "@/hooks/useStoredView"
import { isResultLogged } from "@/lib/utils"
import { CLIENT_PROVIDERS } from "@/lib/providers"
import type { BoardGameResult, GamePlatform, GameResult, GameSort } from "@/types/search"

type GameMode = "video" | "board"

const MODE_OPTIONS = [
  { value: "video", label: "Video games" },
  { value: "board", label: "Board games" },
] as const

const PLATFORM_OPTIONS: { value: GamePlatform; label: string }[] = [
  { value: "pc", label: "PC" }, { value: "playstation", label: "PlayStation" }, { value: "xbox", label: "Xbox" },
  { value: "nintendo", label: "Nintendo" }, { value: "ios", label: "iOS" }, { value: "android", label: "Android" },
  { value: "mac", label: "Mac" }, { value: "linux", label: "Linux" },
]

const SORT_OPTIONS: { value: GameSort; label: string }[] = [
  { value: "relevance", label: "Relevance" }, { value: "rating", label: "Top rated" },
  { value: "newest", label: "Newest" }, { value: "metacritic", label: "Metacritic" },
]

export function GameSearchSection() {
  const { inputValue, setInputValue, query, submitQuery } = useUrlSearchQuery()
  const [mode, setMode] = useState<GameMode>("video")
  const [platform, setPlatform] = useState<GamePlatform | "">("")
  const [sort, setSort] = useState<GameSort>("relevance")

  const [view, setView] = useStoredView("search.view.games")
  const [hideLogged, toggleHideLogged] = useHideLogged("games")

  const search = useProviderSearch<GameResult | BoardGameResult>({
    queryKey: mode === "board"
      ? ["searchBoardGames", query]
      : ["searchGames", query, platform, sort],
    query,
    fetchPage: (page, signal) =>
      mode === "board"
        ? searchBoardGames(query, page, signal)
        : searchGames(query, page, { platform: platform || undefined, sort }, signal),
    hideLogged,
  })
  const { openLog, dialog, entryCountFor } = useSearchLogging<GameResult | BoardGameResult>(search.logs)

  const handleSearch = () => {
    submitQuery()
  }

  const attribution = mode === "board"
    ? CLIENT_PROVIDERS.bgg.attribution
    : CLIENT_PROVIDERS.rawg.attribution

  return (
    <SearchPageShell page="games">
      <SearchHeader
        title="Game search"
        attribution={attribution}
        value={inputValue}
        onChange={setInputValue}
        onSearch={handleSearch}
        busy={search.busy}
      >
        <FilterSelect
          label="Video or board games"
          value={mode}
          onChange={(v) => setMode((v as GameMode) || "video")}
          options={MODE_OPTIONS}
        />
        {mode === "video" && (
          <>
            <FilterSelect label="Platform" value={platform} onChange={setPlatform} options={PLATFORM_OPTIONS} anyLabel="Any platform" />
            <FilterSelect label="Sort" value={sort} onChange={(v) => setSort(v || "relevance")} options={SORT_OPTIONS} />
          </>
        )}
      </SearchHeader>

      <SearchResults query={query} search={search} hideLogged={hideLogged} onToggleHideLogged={toggleHideLogged} view={view} onView={setView}>
        <ResultList
          results={search.visibleResults}
          view={view}
          kindOf={(item) => (item.mediaType === "boardgame" || mode === "board" ? "boardgame" : "game")}
          isLogged={(item) => isResultLogged(search.logs, item)}
          onLog={(item) => openLog(item)}
          entryCount={(item) => entryCountFor(item)}
        />
      </SearchResults>

      {dialog}
    </SearchPageShell>
  )
}

export default GameSearchSection
