import { useEffect, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { Cover } from "@/components/media-view/Cover"
import {
  searchAlbums,
  searchAnime,
  searchBoardGames,
  searchBooks,
  searchGames,
  searchManga,
  searchMovies,
  searchTracks,
  searchTv,
} from "@/api/search"
import { aspectForMedia } from "@/lib/mediaView"
import { matchedEditionLabel } from "@/lib/resultView"
import { findLogForResult } from "@/lib/utils"
import { useReassignLogMutation } from "@/hooks/useLogMutations"
import { fetchMediasQueryOptions } from "@/queryOptions/fetchMediasQueryOptions"
import type { Log } from "@/types/mainTypes"
import type { MediaResult } from "@/types/search"

type ReassignSearchFn = (
  query: string,
  year: number | undefined,
  subtype: string | null,
  signal?: AbortSignal
) => Promise<{ results: MediaResult[]; nextStartIndex: number | null }>

interface ReassignProviderConfig {
  supportsYear?: boolean
  search: ReassignSearchFn
}

const REASSIGN_SEARCHERS: Record<string, ReassignProviderConfig> = {
  book: {
    search: (q, _year, _sub, signal) => searchBooks(q, 1, {}, signal),
  },
  movie: {
    supportsYear: true,
    search: (q, year, _sub, signal) => searchMovies(q, 1, year ? { year } : {}, signal),
  },
  tv: {
    supportsYear: true,
    search: (q, year, _sub, signal) => searchTv(q, 1, year ? { year } : {}, signal),
  },
  anime: {
    search: (q, _year, _sub, signal) => searchAnime(q, 1, {}, "anime", signal),
  },
  manga: {
    search: (q, _year, _sub, signal) => searchManga(q, 1, {}, signal),
  },
  game: {
    search: (q, _year, _sub, signal) => searchGames(q, 1, {}, signal),
  },
  boardgame: {
    search: (q, _year, _sub, signal) => searchBoardGames(q, 1, signal),
  },
  music: {
    search: (q, _year, sub, signal) =>
      sub === "track" ? searchTracks(q, 1, signal) : searchAlbums(q, 1, signal),
  },
}

// eslint-disable-next-line react-refresh/only-export-components
export function canReassignMediaType(
  mediaTypeName?: string | null,
  subtype?: string | null
): boolean {
  const normalized = mediaTypeName?.toLowerCase() ?? ""
  if (!(normalized in REASSIGN_SEARCHERS)) return false
  if (normalized === "tv" && subtype?.toLowerCase() === "season") return false
  return true
}

interface ReassignMediaDialogProps {
  log: Log
  open: boolean
  onOpenChange: (open: boolean) => void
  onReassigned?: (updated: Log) => void
}

const SOURCE_MODE_OPTIONS = [
  { value: "provider", label: "Provider" },
  { value: "custom", label: "My custom media" },
] as const

export function ReassignMediaDialog({ log, open, onOpenChange, onReassigned }: ReassignMediaDialogProps) {
  const [sourceMode, setSourceMode] = useState<"provider" | "custom">("provider")
  const [query, setQuery] = useState(log.media.title)
  const [customQuery, setCustomQuery] = useState("")
  const [year, setYear] = useState("")
  const [submitted, setSubmitted] = useState<{ query: string; year: string }>({
    query: log.media.title,
    year: "",
  })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setSourceMode("provider")
    setQuery(log.media.title)
    setCustomQuery("")
    setYear("")
    setSubmitted({ query: log.media.title, year: "" })
    setError(null)
  }, [open, log.id, log.media.title])

  const mediaType = log.media.mediaType?.name?.toLowerCase() ?? ""
  const subtype = log.media.subtype?.toLowerCase() ?? null
  const providerConfig = REASSIGN_SEARCHERS[mediaType]
  const supportsYear = Boolean(providerConfig?.supportsYear)
  const titleLabel = mediaType === "movie" ? "Movie title" : "Title"

  const { data, isLoading, isFetching, isError } = useQuery({
    queryKey: ["reassign-search", mediaType, subtype ?? "", submitted.query, submitted.year],
    queryFn: ({ signal }) => {
      if (!providerConfig) return Promise.resolve({ results: [], nextStartIndex: null })
      const yearNum = submitted.year ? Number(submitted.year) : undefined
      return providerConfig.search(submitted.query, yearNum, subtype, signal)
    },
    enabled:
      open &&
      sourceMode === "provider" &&
      canReassignMediaType(mediaType, subtype) &&
      submitted.query.trim().length > 0,
  })

  const {
    data: allMedias = [],
    isLoading: isCustomLoading,
    isError: isCustomError,
  } = useQuery({
    ...fetchMediasQueryOptions(),
    enabled: open && sourceMode === "custom",
  })

  const results = data?.results ?? []
  const customMediasOfType = allMedias.filter(
    (m) => !m.provider && m.mediaType?.name?.toLowerCase() === mediaType
  )
  const normalizedCustomQuery = customQuery.trim().toLowerCase()
  const filteredCustomMedias = normalizedCustomQuery
    ? customMediasOfType.filter((m) => {
        if (m.title.toLowerCase().includes(normalizedCustomQuery)) return true
        if (m.creator?.toLowerCase().includes(normalizedCustomQuery)) return true
        if (m.altTitles?.some((alt) => alt.title.toLowerCase().includes(normalizedCustomQuery))) {
          return true
        }
        return false
      })
    : customMediasOfType

  const mutation = useReassignLogMutation(log.id, {
    onSuccess: (updated) => {
      setError(null)
      onOpenChange(false)
      onReassigned?.(updated)
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : "Failed to change match")
    },
  })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (sourceMode === "custom") return
    const q = query.trim()
    if (!q) return
    setError(null)
    setSubmitted({ query: q, year: year.trim() })
  }

  const isCurrent = (item: MediaResult) => Boolean(item.sourceId && findLogForResult([log], item))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display">Change match…</DialogTitle>
          <DialogDescription>
            Pick the right item for &ldquo;{log.media.title}&rdquo;. Its entries, review, tags, collections and
            letters move with it.
          </DialogDescription>
        </DialogHeader>

        <SegmentedControl
          ariaLabel="Match source"
          tone="card"
          options={SOURCE_MODE_OPTIONS}
          value={sourceMode}
          onChange={(next) => {
            setError(null)
            setSourceMode(next)
          }}
        />

        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor="reassign-title" className="block text-xs uppercase tracking-wider text-muted-foreground">
              Title
            </label>
            <Input
              id="reassign-title"
              aria-label={titleLabel}
              value={sourceMode === "custom" ? customQuery : query}
              onChange={(e) =>
                sourceMode === "custom" ? setCustomQuery(e.target.value) : setQuery(e.target.value)
              }
              placeholder={sourceMode === "custom" ? "Filter custom media…" : "Search title…"}
            />
          </div>
          {sourceMode === "provider" && supportsYear && (
            <div className="w-24">
              <label htmlFor="reassign-year" className="block text-xs uppercase tracking-wider text-muted-foreground">
                Year
              </label>
              <Input
                id="reassign-year"
                aria-label="Year"
                value={year}
                onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))}
                inputMode="numeric"
                placeholder="Any"
              />
            </div>
          )}
          {sourceMode === "provider" && (
            <Button type="submit" disabled={!query.trim()}>
              Search
            </Button>
          )}
        </form>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="max-h-[50vh] space-y-2 overflow-y-auto py-2">
          {sourceMode === "custom" ? (
            isCustomLoading ? (
              <p className="font-hand text-lg text-muted-foreground">Loading…</p>
            ) : isCustomError ? (
              <p className="text-sm text-destructive">Failed to load custom media.</p>
            ) : customMediasOfType.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No custom media of this type yet. Create one in Media first.
              </p>
            ) : filteredCustomMedias.length === 0 ? (
              <p className="text-sm text-muted-foreground">No matches found.</p>
            ) : (
              filteredCustomMedias.map((m) => {
                const current = m.id === log.media.id
                const aspect = aspectForMedia(m)
                return (
                  <div key={m.id} className="flex items-start gap-3 rounded-md p-2 hover:bg-muted/50">
                    <div className="shrink-0 overflow-hidden rounded-md">
                      <Cover id={m.id} title={m.title} imageUrl={m.imageUrl} aspect={aspect} size="row" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium [overflow-wrap:anywhere]">
                        {m.title}
                        {m.year ? <span className="text-muted-foreground"> ({m.year})</span> : null}
                      </p>
                      {m.creator && (
                        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{m.creator}</p>
                      )}
                      {m.description && (
                        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{m.description}</p>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={current ? "ghost" : "outline"}
                      disabled={current || mutation.isPending}
                      onClick={() => {
                        setError(null)
                        mutation.mutate({ mediaId: m.id })
                      }}
                    >
                      {current ? "Current" : "Select"}
                    </Button>
                  </div>
                )
              })
            )
          ) : (isLoading || isFetching) && results.length === 0 ? (
            <p className="font-hand text-lg text-muted-foreground">Searching…</p>
          ) : isError ? (
            <p className="text-sm text-destructive">Search failed. Try another title.</p>
          ) : results.length === 0 ? (
            <p className="text-sm text-muted-foreground">No matches found.</p>
          ) : (
            results.map((item) => {
              const current = isCurrent(item)
              const aspect = aspectForMedia({
                mediaType: { name: item.mediaType },
                subtype: item.subtype,
              })
              const editionSubtitle = matchedEditionLabel(item)
              return (
                <div key={`${item.source}:${item.sourceId}`} className="flex items-start gap-3 rounded-md p-2 hover:bg-muted/50">
                  <div className="shrink-0 overflow-hidden rounded-md">
                    <Cover id={item.sourceId} title={item.title} imageUrl={item.imageUrl} aspect={aspect} size="row" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium [overflow-wrap:anywhere]">
                      {item.title}
                      {item.year ? <span className="text-muted-foreground"> ({item.year})</span> : null}
                    </p>
                    {editionSubtitle && (
                      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{editionSubtitle}</p>
                    )}
                    {item.creator && (
                      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{item.creator}</p>
                    )}
                    {item.originalTitle && item.originalTitle !== item.title && (
                      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{item.originalTitle}</p>
                    )}
                    {item.description && (
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{item.description}</p>
                    )}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant={current ? "ghost" : "outline"}
                    disabled={current || mutation.isPending}
                    onClick={() => {
                      setError(null)
                      mutation.mutate(item)
                    }}
                  >
                    {current ? "Current" : "Select"}
                  </Button>
                </div>
              )
            })
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
