import { useEffect, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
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
import { findLogForResult } from "@/lib/utils"
import { useReassignLogMutation } from "@/hooks/useLogMutations"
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

export function ReassignMediaDialog({ log, open, onOpenChange, onReassigned }: ReassignMediaDialogProps) {
  const [query, setQuery] = useState(log.media.title)
  const [year, setYear] = useState("")
  const [submitted, setSubmitted] = useState<{ query: string; year: string }>({
    query: log.media.title,
    year: "",
  })
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setQuery(log.media.title)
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
    enabled: open && canReassignMediaType(mediaType, subtype) && submitted.query.trim().length > 0,
  })

  const results = data?.results ?? []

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

        <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1">
            <label htmlFor="reassign-title" className="block text-xs uppercase tracking-wider text-muted-foreground">
              Title
            </label>
            <Input
              id="reassign-title"
              aria-label={titleLabel}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title…"
            />
          </div>
          {supportsYear && (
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
          <Button type="submit" disabled={!query.trim()}>
            Search
          </Button>
        </form>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <div className="max-h-[50vh] space-y-2 overflow-y-auto py-2">
          {(isLoading || isFetching) && results.length === 0 ? (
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
              const shownTitle = item.edition?.title?.trim() || item.title
              const workSubtitle = shownTitle !== item.title ? item.title : null
              const editionLang = item.edition?.language?.trim() || null
              return (
                <div key={`${item.source}:${item.sourceId}`} className="flex items-start gap-3 rounded-md p-2 hover:bg-muted/50">
                  <div className="shrink-0 overflow-hidden rounded-md">
                    <Cover id={item.sourceId} title={item.title} imageUrl={item.imageUrl} aspect={aspect} size="row" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium [overflow-wrap:anywhere]">
                      {shownTitle}
                      {item.year ? <span className="text-muted-foreground"> ({item.year})</span> : null}
                    </p>
                    {workSubtitle && (
                      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                        {workSubtitle}
                        {editionLang ? ` · ${editionLang}` : ""}
                      </p>
                    )}
                    {item.creator && (
                      <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{item.creator}</p>
                    )}
                    {item.originalTitle && item.originalTitle !== shownTitle && item.originalTitle !== workSubtitle && (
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
