import { useState, type ReactNode } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { MoreHorizontal, Loader2 } from "lucide-react"
import type { Log } from "@/types/mainTypes"
import { Button } from "@/components/ui/button"
import { CoverActionTrigger } from "@/components/media-view/CoverActionTrigger"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { providerLinks } from "@/lib/providerLinks"
import { AddToCollectionDialog } from "@/features/collections"
import { WriteLetterDialog } from "@/features/letters"
import { canReassignMediaType, ReassignMediaDialog } from "./ReassignMediaDialog"
import { refreshMedia } from "@/api/media"
import { fetchLogsQueryOptions } from "@/queryOptions/fetchLogsQueryOptions"
import { fetchMediasQueryOptions } from "@/queryOptions/fetchMediasQueryOptions"

interface LogActionsProps {
  log: Log
  onEdit: (log: Log) => void
  onDelete: (log: Log) => void
  extraMenuItems?: ReactNode
  cover?: ReactNode
  coverSize?: "row" | "tile"
}

export function LogActions({ log, onEdit, onDelete, extraMenuItems, cover, coverSize }: LogActionsProps) {
  const [collectionDialogOpen, setCollectionDialogOpen] = useState(false)
  const [reassignOpen, setReassignOpen] = useState(false)
  const [writingLetter, setWritingLetter] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [errorToast, setErrorToast] = useState<string | null>(null)
  const queryClient = useQueryClient()

  const links = providerLinks(log.media)
  const isCustom = !log.media.provider
  const canReassign = canReassignMediaType(log.media.mediaType?.name, log.media.subtype)

  const handleRefresh = async () => {
    if (isRefreshing) return
    setErrorToast(null)
    setIsRefreshing(true)
    try {
      await refreshMedia(log.media.id)
      queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchMediasQueryOptions().queryKey })
    } catch (err: unknown) {
      setErrorToast((err as Error)?.message || "Failed to refresh media")
    } finally {
      setIsRefreshing(false)
    }
  }

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          {cover ? (
            <CoverActionTrigger label={"Actions for " + log.media.title} size={coverSize ?? "row"}>
              {cover}
            </CoverActionTrigger>
          ) : (
            <Button variant="ghost" size="icon" className="size-9 text-muted-foreground" aria-label={"Actions for " + log.media.title}>
              <MoreHorizontal />
            </Button>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {links.map((link) => (
            <DropdownMenuItem key={link.href} asChild>
              <a href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a>
            </DropdownMenuItem>
          ))}
          {links.length > 0 && <DropdownMenuSeparator />}
          <DropdownMenuItem onSelect={() => setCollectionDialogOpen(true)}>Add to collection…</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setWritingLetter(true)}>Write a letter to later…</DropdownMenuItem>
          {extraMenuItems}
          {!isCustom && (
            <DropdownMenuItem
              disabled={isRefreshing}
              onSelect={(e) => {
                e.preventDefault()
                handleRefresh()
              }}
            >
              {isRefreshing ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  Refreshing…
                </>
              ) : (
                "Refresh from provider"
              )}
            </DropdownMenuItem>
          )}
          {canReassign && (
            <DropdownMenuItem onSelect={() => setReassignOpen(true)}>Change match…</DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => onEdit(log)}>Edit log</DropdownMenuItem>
          <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => onDelete(log)}>Delete log</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <div aria-live="assertive" aria-atomic="true" className="fixed bottom-4 right-4 z-50 pointer-events-none">
        {errorToast && (
          <div
            role="alert"
            className="toast-enter pointer-events-auto rounded-lg border border-destructive/20 bg-card px-4 py-2.5 text-sm text-destructive shadow-lg flex items-center gap-2"
          >
            <span>{errorToast}</span>
            <button
              type="button"
              onClick={() => setErrorToast(null)}
              aria-label="Dismiss error"
              className="ml-1 inline-flex size-6 items-center justify-center rounded-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      {writingLetter && <WriteLetterDialog log={log} onClose={() => setWritingLetter(false)} />}

      <AddToCollectionDialog
        log={log}
        open={collectionDialogOpen}
        onOpenChange={setCollectionDialogOpen}
      />
      {canReassign && (
        <ReassignMediaDialog
          log={log}
          open={reassignOpen}
          onOpenChange={setReassignOpen}
        />
      )}
    </>
  )
}
