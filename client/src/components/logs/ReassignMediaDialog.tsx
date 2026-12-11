import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Cover } from "@/components/media-view/Cover"
import { searchMovies } from "@/api/search"
import { reassignLogMedia } from "@/api/logs"
import { fetchLogsQueryOptions } from "@/queryOptions/fetchLogsQueryOptions"
import { fetchCollectionsQueryOptions } from "@/queryOptions/collectionQueryOptions"
import type { Log } from "@/types/mainTypes"
import type { MovieResult } from "@/types/search"

interface ReassignMediaDialogProps {
  log: Log
  open: boolean
  onOpenChange: (open: boolean) => void
  onReassigned?: (updated: Log) => void
}

/**
 * "Change match…": move a log to the right catalogue item. The log keeps its entries, review, tags, collections
 * and letters; if the user already has a log on the target, the two logs merge. Search defaults to the logged
 * title with the year blank so premiere-year vs theatrical-year variants both appear.
 */
export function ReassignMediaDialog({ log, open, onOpenChange, onReassigned }: ReassignMediaDialogProps) {
  const queryClient = useQueryClient()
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

  const { data, isLoading, isFetching, isError } = useQuery({
    queryKey: ["reassign-movie-search", submitted.query, submitted.year],
    queryFn: () => searchMovies(submitted.query, 1, submitted.year ? { year: Number(submitted.year) } : {}),
    enabled: open && submitted.query.trim().length > 0,
  })

  const results = data?.results ?? []

  const mutation = useMutation({
    mutationFn: (item: MovieResult) => reassignLogMedia(log.id, item),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: ["collection"] })
      setError(null)
      onOpenChange(false)
      onReassigned?.(updated)
    },
    onError: (err: unknown) => {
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

  const isCurrent = (item: MovieResult) =>
    log.media.provider === "tmdb" && item.sourceId === log.media.providerId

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
              aria-label="Movie title"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Movie title…"
            />
          </div>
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
            <p className="text-sm text-muted-foreground">No movies found.</p>
          ) : (
            results.map((item) => {
              const current = isCurrent(item)
              return (
                <div key={item.sourceId} className="flex items-start gap-3 rounded-md p-2 hover:bg-muted/50">
                  <div className="shrink-0 overflow-hidden rounded-md">
                    <Cover id={item.sourceId} title={item.title} imageUrl={item.imageUrl} aspect="portrait" size="row" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium [overflow-wrap:anywhere]">
                      {item.title}
                      {item.year ? <span className="text-muted-foreground"> ({item.year})</span> : null}
                    </p>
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
