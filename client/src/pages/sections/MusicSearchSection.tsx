import { useState } from "react"
import { searchAlbums, searchTracks } from "@/api/search"
import { SearchPageShell } from "@/components/search/SearchPageShell"
import { SearchHeader } from "@/components/search/SearchHeader"
import { SearchResults } from "@/components/search/SearchResults"
import { FilterSelect } from "@/components/search/SearchControls"
import { ResultList } from "@/components/search/ResultList"
import { AlbumItem } from "@/components/music/AlbumItem"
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
  const [inputValue, setInputValue] = useState("")
  const [query, setQuery] = useState("")
  const [searchMode, setSearchMode] = useState<MusicMode>("albums")

  const [view, setView] = useStoredView("search.view.music")
  const [hideLogged, toggleHideLogged] = useHideLogged("music")

  const search = useProviderSearch<MusicResult>({
    queryKey: searchQueryKeys.music(searchMode, query),
    query,
    fetchPage: (page) => (searchMode === "tracks" ? searchTracks(query, page) : searchAlbums(query, page)),
    hideLogged,
  })
  const { openLog, dialog, entryCountFor } = useSearchLogging<MusicResult | MusicTrackResult>(search.logs)

  const handleSearch = () => {
    if (inputValue.trim()) setQuery(inputValue.trim())
  }

  const handleTrackMore = (track: MusicTrackResult, album: MusicResult) => {
    const existing = findLogForResult(search.logs, track) ?? (track.myLog ? search.logs.find((l) => l.id === track.myLog?.id) : undefined)
    openLog(track, { parent: album, existing })
  }

  const albumItems = search.visibleResults.map((album) => (
    <AlbumItem
      key={album.sourceId}
      album={album}
      view={view}
      logs={search.logs}
      entryCount={entryCountFor(album)}
      onLog={(item) => openLog(item)}
      onMore={handleTrackMore}
    />
  ))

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
          view === "grid" ? (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-5 gap-y-7">
              {albumItems}
            </ul>
          ) : (
            <ul className="flex flex-col gap-3">{albumItems}</ul>
          )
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
