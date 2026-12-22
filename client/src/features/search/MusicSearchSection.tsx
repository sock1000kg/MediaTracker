import { useState } from "react"
import { searchAlbums, searchTracks } from "@/api/search"
import { SearchPageShell } from "./SearchPageShell"
import { SearchHeader } from "./SearchHeader"
import { SearchResults } from "./SearchResults"
import { FilterSelect } from "./SearchControls"
import { ResultList } from "./ResultList"
import { AlbumItem } from "./AlbumItem"
import { useUrlSearchQuery } from "./useUrlSearchQuery"
import { useHideLogged } from "@/hooks/useHideLogged"
import { useProviderSearch } from "@/hooks/useProviderSearch"
import { useSearchLogging } from "@/hooks/useSearchLogging"
import { useStoredView } from "@/hooks/useStoredView"
import { findLogForResult, isResultLogged } from "@/lib/utils"
import { CLIENT_PROVIDERS } from "@/lib/providers"
import { MUSIC_SEARCH_PLACEHOLDER } from "@/lib/searchQuery"
import type { MusicResult, MusicTrackResult } from "@/types/search"
import { searchQueryKeys } from "@/queryOptions/searchQueryKeys"

type MusicMode = "albums" | "tracks"

const MODE_OPTIONS: { value: MusicMode; label: string }[] = [
  { value: "albums", label: "Albums" },
  { value: "tracks", label: "Tracks" },
]

export function MusicSearchSection() {
  const { inputValue, setInputValue, query, submitQuery } = useUrlSearchQuery()
  const [searchMode, setSearchMode] = useState<MusicMode>("albums")

  const [view, setView] = useStoredView("search.view.music")
  const [hideLogged, toggleHideLogged] = useHideLogged("music")

  const search = useProviderSearch<MusicResult>({
    queryKey: searchQueryKeys.music(searchMode, query),
    query,
    fetchPage: (page, signal) => (searchMode === "tracks" ? searchTracks(query, page, signal) : searchAlbums(query, page, signal)),
    hideLogged,
  })
  const { openLog, dialog, entryCountFor } = useSearchLogging<MusicResult | MusicTrackResult>(search.logs)

  const handleSearch = () => {
    submitQuery()
  }

  const handleTrackMore = (track: MusicTrackResult, album: MusicResult) => {
    const existing = findLogForResult(search.logs, track) ?? (track.myLog ? search.logs.find((l) => l.id === track.myLog?.id) : undefined)
    openLog(track, { parent: album, existing })
  }

  return (
    <SearchPageShell page="music">
      <SearchHeader
        title="Music search"
        attribution={CLIENT_PROVIDERS.musicbrainz.attribution}
        placeholder={MUSIC_SEARCH_PLACEHOLDER}
        value={inputValue}
        onChange={setInputValue}
        onSearch={handleSearch}
        busy={search.busy}
      >
        <FilterSelect label="Albums or tracks" value={searchMode} onChange={(v) => setSearchMode(v || "albums")} options={MODE_OPTIONS} />
      </SearchHeader>

      <SearchResults query={query} search={search} hideLogged={hideLogged} onToggleHideLogged={toggleHideLogged} view={view} onView={setView}>
        {searchMode === "albums" ? (
          <ResultList
            results={search.visibleResults}
            view={view}
            renderItem={(album, v) => (
              <AlbumItem
                key={album.sourceId}
                album={album}
                view={v}
                logs={search.logs}
                entryCount={entryCountFor(album)}
                onLog={(item) => openLog(item)}
                onMore={handleTrackMore}
              />
            )}
          />
        ) : (
          <ResultList
            results={search.visibleResults}
            view={view}
            kindOf={() => "music"}
            isLogged={(item) => isResultLogged(search.logs, item)}
            onLog={(item) => openLog(item)}
            entryCount={(item) => entryCountFor(item)}
          />
        )}
      </SearchResults>

      {dialog}
    </SearchPageShell>
  )
}

export default MusicSearchSection
