import { useState, useSyncExternalStore } from "react"
import { X } from "lucide-react"
import type { EntriesChange, EntryInput, Log, LogStatus } from "@/types/mainTypes"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Button } from "@/components/ui/button"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { TagInput } from "@/components/tags/TagInput"
import { Cover } from "@/components/media-view/Cover"
import { AddToCollectionDialog } from "@/features/collections"
import { canReassignMediaType, ReassignMediaDialog } from "./ReassignMediaDialog"
import { useLiveLog } from "@/hooks/useLogMutations"
import { EntryCard, type EntryMediaInfo } from "./EntryCard"
import { RelogPrompt, WriteLetterDialog } from "@/features/letters"
import { aspectForMedia } from "@/lib/mediaView"
import { formatLogDate } from "@/lib/logView"
import { cn } from "@/lib/utils"
import { useJournalDialogState } from "./useJournalDialogState"

export interface JournalMedia extends EntryMediaInfo {
  id: string
  title: string
  imageUrl?: string | null
  creator?: string | null
  year?: string | number | null
}

/** What one Save commits: the changed log fields, and the entries (edit) or the one first entry (create). */
export interface JournalSave {
  /** Only the fields that changed (edit), or the fields that were filled in (create). */
  log: Partial<Log>
  /** Edit mode: entries to create, update and delete in the same request. */
  entries?: EntriesChange
  /** Create mode: the first entry, when the card has any content. */
  entry?: EntryInput | null
}

interface LogJournalDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  media: JournalMedia
  /** The saved log (edit mode); absent when creating one. */
  log?: Log | null
  /** Create mode: what the first entry starts with (e.g. the edition a book search matched). */
  initialEntry?: EntryInput
  onSave: (save: JournalSave) => Promise<unknown>
}

function useIsPhone(): boolean {
  return useSyncExternalStore(
    (onStoreChange) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => {}
      const mql = window.matchMedia("(max-width: 767px)")
      mql.addEventListener("change", onStoreChange)
      return () => mql.removeEventListener("change", onStoreChange)
    },
    () => typeof window !== "undefined" && Boolean(window.matchMedia?.("(max-width: 767px)")?.matches),
    () => false
  )
}

/**
 * The one dialog to create or edit a log: mockup D.
 * The left page uses bg-card (the log: title, cover, rating, status, tags, review, collections);
 * the right page uses bg-background with soft inset shadow (the entries feed).
 * Everything is staged; one atomic Save commits it.
 */
export function LogJournalDialog(props: LogJournalDialogProps) {
  // A fresh state every time the dialog opens
  const [session, setSession] = useState(0)
  const [wasOpen, setWasOpen] = useState(props.open)
  if (props.open !== wasOpen) {
    setWasOpen(props.open)
    if (props.open) setSession((s) => s + 1)
  }
  return <JournalBook key={session} {...props} />
}

function JournalBook({ open, onOpenChange, media, log, initialEntry, onSave }: LogJournalDialogProps) {
  const isPhone = useIsPhone()
  const canReassign = canReassignMediaType(log?.media?.mediaType?.name, log?.media?.subtype)
  const liveCollectionIds = useLiveLog(log)?.collectionIds ?? []

  // Pure presentation and sub-dialog UI state
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [tab, setTab] = useState<"log" | "entries">("log")
  const [collectionsOpen, setCollectionsOpen] = useState(false)
  const [reassignOpen, setReassignOpen] = useState(false)
  const [writingLetter, setWritingLetter] = useState(false)

  const {
    limits,
    isEdit,
    status,
    rating,
    setRating,
    notes,
    setNotes,
    tags,
    setTags,
    cards,
    saving,
    saveError,
    validationError,
    ratingError,
    blocker,
    live,
    atCap,
    createAddBlocked,
    longCards,
    confirmDiscard,
    setConfirmDiscard,
    relogLetter,
    setRelogLetter,
    requestClose,
    updateCardDraft,
    editCard,
    doneCard,
    discardCard,
    deleteCard,
    undoCard,
    changeStatus,
    addEntry,
    save,
  } = useJournalDialogState({ log, initialEntry, onSave, onOpenChange })

  const allExpanded = longCards.length > 0 && longCards.every((c) => expanded[c.key])
  const toggleCardExpanded = (key: string) =>
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }))
  const toggleAllExpanded = () =>
    setExpanded(allExpanded ? {} : Object.fromEntries(longCards.map((c) => [c.key, true])))
  const handleAddEntry = () => {
    addEntry()
    setTab("entries")
  }

  const aspect = aspectForMedia({
    mediaType: typeof media.mediaType === "string" ? { name: media.mediaType } : media.mediaType,
    subtype: media.subtype,
  })
  const byline = [media.creator, media.year].filter(Boolean).join(" · ")
  const footerError = saveError ?? validationError
  const noteCount = notes.length

  const coverDims = aspect === "square"
    ? "w-[112px] h-[112px] sm:w-[160px] sm:h-[160px]"
    : aspect === "wide"
    ? "w-[112px] h-[70px] sm:w-[160px] sm:h-[100px]"
    : "w-[112px] h-[160px] sm:w-[160px] sm:h-[228px]"

  const logPage = (
    <section
      id="journal-panel-log"
      role="tabpanel"
      aria-labelledby="journal-tab-log"
      className={cn(
        "col-start-1 row-start-2 md:col-start-1 md:row-start-1 min-h-0 min-w-0 overflow-y-auto overscroll-contain bg-card p-6 sm:p-8 space-y-6",
        tab !== "log" && "max-md:hidden"
      )}
    >
      {/* Cover block: cover at 160x228 (112x160 phones), title, byline, rating, date */}
      <div className="flex items-start gap-4 sm:gap-6">
        <div className={cn("shrink-0 overflow-hidden rounded-md", coverDims, "[&>img]:size-full [&>div]:size-full")}>
          <Cover id={media.id} title={media.title} imageUrl={media.imageUrl} aspect={aspect} size="tile" />
        </div>
        <div className="min-w-0 flex-1 space-y-1.5">
          <DialogTitle className="font-display text-[26px] font-semibold leading-tight [overflow-wrap:anywhere]">
            {media.title}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {isEdit ? "Edit log" : "New log"}
          </DialogDescription>
          {byline && <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{byline}</p>}

          {/* Rating (B2): big number itself, dashed underline turning solid primary on hover/focus */}
          <div className="pt-2">
            <label htmlFor="journal-rating" className="sr-only">Rating out of 100</label>
            <div className="flex items-baseline gap-1.5">
              <input
                id="journal-rating"
                type="text"
                inputMode="numeric"
                value={rating}
                onChange={(e) => setRating(e.target.value)}
                placeholder="–"
                className="journal-rating-input font-display text-[44px] leading-none text-primary text-right w-[3.5ch] bg-transparent outline-none placeholder:text-muted-foreground/60 transition-colors"
              />
              <span className="font-display text-base text-muted-foreground">/ 100</span>
            </div>
            {ratingError && (
              <p role="alert" className="mt-1 text-xs text-destructive">{ratingError}</p>
            )}
          </div>

          {log?.logged_at && formatLogDate(log.logged_at) && (
            <p className="text-xs text-muted-foreground pt-1">Logged {formatLogDate(log.logged_at)}</p>
          )}
        </div>
      </div>

      {/* Status (B3) */}
      <div>
        <label htmlFor="journal-status" className="block text-xs uppercase tracking-wider text-muted-foreground">Status</label>
        <Select value={status} onValueChange={(v: LogStatus) => changeStatus(v)}>
          <SelectTrigger
            id="journal-status"
            className="journal-field mt-1 flex w-full border-none rounded-none shadow-none bg-transparent px-0 py-2 text-sm focus-visible:ring-2 focus-visible:ring-ring focus:outline-none"
          >
            <SelectValue placeholder="Select status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="completed">Completed</SelectItem>
            <SelectItem value="in progress">In Progress</SelectItem>
            <SelectItem value="wishlist">Wishlist</SelectItem>
            <SelectItem value="dropped">Dropped</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Tags under status as its own full-width row (B3) */}
      <div>
        <label htmlFor="journal-tags-input" className="block text-xs uppercase tracking-wider text-muted-foreground">Tags</label>
        <div className="mt-1">
          <TagInput id="journal-tags-input" variant="underlined" value={tags} onChange={setTags} />
        </div>
      </div>

      {/* Review (B4): borderless font-display textarea */}
      <div className="flex-1 flex flex-col">
        <label htmlFor="journal-review" className="block text-xs uppercase tracking-wider text-muted-foreground">Review</label>
        <textarea
          id="journal-review"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={limits.notes.maxLength}
          rows={5}
          className="mt-1 block w-full min-w-0 border-0 border-none bg-transparent font-display text-base leading-[1.7] min-h-32 flex-1 resize-none overflow-y-auto [field-sizing:content] [overflow-wrap:anywhere] rounded-xs outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring placeholder:text-muted-foreground/60"
          placeholder="Write your thoughts..."
        />
        <div className="mt-1 text-right text-xs tabular-nums text-muted-foreground">{noteCount}/{limits.notes.maxLength}</div>
      </div>

      {/* Collections (B5): link-style text button in text-primary */}
      {log && (
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            onClick={() => setCollectionsOpen(true)}
            className="text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
          >
            Collections ({liveCollectionIds.length}) · Add to collection…
          </button>
          <button
            type="button"
            onClick={() => setWritingLetter(true)}
            className="text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
          >
            Seal a letter…
          </button>
          {canReassign && (
            <button
              type="button"
              onClick={() => setReassignOpen(true)}
              className="text-sm font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xs"
            >
              Change match…
            </button>
          )}
        </div>
      )}
    </section>
  )

  const entriesPage = (
    <section
      id="journal-panel-entries"
      role="tabpanel"
      aria-labelledby="journal-tab-entries"
      className={cn(
        "col-start-1 row-start-2 md:col-start-2 md:row-start-1 min-h-0 min-w-0 overflow-y-auto overscroll-contain scroll-pt-16 bg-background journal-right-page relative flex flex-col",
        tab !== "entries" && "max-md:hidden"
      )}
    >
      {/* Sticky header inside right page (C1): no border */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 bg-background/95 px-6 py-4 backdrop-blur">
        <h3 className="font-display text-[22px] font-semibold">Entries ({live.length})</h3>
        <div className="flex items-center gap-3">
          {longCards.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={toggleAllExpanded}
            >
              {allExpanded ? "Collapse all" : "Expand all"}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="rounded-full border-primary text-primary hover:bg-primary/10"
            disabled={atCap || createAddBlocked}
            onClick={handleAddEntry}
            aria-label="Add entry"
          >
            <span aria-hidden="true">+ </span>Add entry
          </Button>
          {/* Desktop Close button moved inside entries page header */}
          {!isPhone && (
            <Button type="button" size="icon" variant="ghost" aria-label="Close" onClick={requestClose} className="rounded-full">
              <X className="size-4" />
            </Button>
          )}
        </div>
      </div>

      <div className="flex-1 px-6 py-4 pb-24 space-y-2">
        {atCap && (
          <p className="text-xs text-muted-foreground">
            A log can hold up to {limits.logs.maxEntriesPerLog} entries. Delete one to add another.
          </p>
        )}
        {createAddBlocked && !atCap && (
          <p className="text-xs text-muted-foreground">Save the log to add more entries</p>
        )}

        {cards.length === 0 ? (
          <div className="py-12 text-center">
            <p className="font-display italic text-base text-muted-foreground">No entries yet.</p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-4 rounded-full border-primary text-primary hover:bg-primary/10"
              disabled={atCap}
              onClick={handleAddEntry}
              aria-label="Add entry"
            >
              <span aria-hidden="true">+ </span>Add entry
            </Button>
          </div>
        ) : (
          <ul className="[&>li+li]:mt-5 [&>li+li]:border-t [&>li+li]:border-dashed [&>li+li]:border-muted-foreground/20 [&>li+li]:pt-5">
            {cards.map((c) => (
              <EntryCard
                key={c.key}
                card={c}
                media={media}
                expanded={Boolean(expanded[c.key])}
                onToggleExpanded={() => toggleCardExpanded(c.key)}
                onChange={(draft) => updateCardDraft(c.key, draft)}
                onEdit={() => editCard(c.key)}
                onDone={() => doneCard(c.key)}
                onDiscard={() => discardCard(c.key)}
                onDelete={() => deleteCard(c.key)}
                onUndo={() => undoCard(c.key)}
                canDelete={isEdit}
              />
            ))}
          </ul>
        )}
      </div>
    </section>
  )

  return (
    <>
      <Dialog open={open} onOpenChange={(next) => { if (next) onOpenChange(true); else requestClose() }}>
        <DialogContent
          showCloseButton={false}
          className={cn(
            "journal-dialog grid overflow-hidden p-0",
            "w-[min(1100px,calc(100vw-2rem))] max-w-none sm:max-w-none h-[min(85dvh,780px)]",
            "max-md:h-dvh max-md:w-screen max-md:rounded-none max-md:border-0",
            "grid-cols-1 grid-rows-[auto_minmax(0,1fr)_auto]",
            "md:grid-cols-[420px_minmax(0,1fr)] md:grid-rows-[minmax(0,1fr)]"
          )}
        >
          {/* Phones only (< md): close button at top right above/beside pill tabs */}
          {isPhone && (
            <div className="col-start-1 row-start-1 flex items-center justify-between px-4 pt-3 pb-2 md:hidden">
              <SegmentedControl
                role="tablist"
                ariaLabel="Log pages"
                tone="card"
                value={tab}
                onChange={setTab}
                options={[
                  { value: "log", label: "Log", id: "journal-tab-log", ariaControls: "journal-panel-log" },
                  { value: "entries", label: `Entries (${live.length})`, id: "journal-tab-entries", ariaControls: "journal-panel-entries" },
                ]}
              />
              <Button type="button" size="icon" variant="ghost" aria-label="Close" onClick={requestClose} className="rounded-full">
                <X className="size-4" />
              </Button>
            </div>
          )}

          {logPage}
          {entriesPage}

          {/* Footer: on md sitting at the bottom of the right page with fade; on mobile fixed at bottom */}
          <footer
            className={cn(
              "col-start-1 row-start-3 md:col-start-2 md:row-start-1 md:self-end",
              "flex flex-wrap items-center justify-end gap-2 px-6 py-4 z-20",
              "max-md:bg-background max-md:journal-mobile-footer",
              "md:bg-gradient-to-t md:from-background md:via-background/95 md:to-transparent md:pt-8 md:pointer-events-none md:[&>*]:pointer-events-auto"
            )}
          >
            <p role="alert" className="mr-auto min-w-0 text-sm text-destructive [overflow-wrap:anywhere]">{footerError}</p>
            <Button type="button" variant="ghost" onClick={requestClose} disabled={saving}>Cancel</Button>
            <Button type="button" variant="amber" onClick={save} disabled={saving || Boolean(blocker)}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </footer>
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirmDiscard} onOpenChange={setConfirmDiscard}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard your changes?</AlertDialogTitle>
            <AlertDialogDescription>Your unsaved changes to this log and its entries will be lost.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setConfirmDiscard(false); onOpenChange(false) }}>Discard</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {log && <AddToCollectionDialog log={{ ...log, collectionIds: liveCollectionIds }} open={collectionsOpen} onOpenChange={setCollectionsOpen} />}
      {log && canReassign && (
        <ReassignMediaDialog
          log={log}
          open={reassignOpen}
          onOpenChange={setReassignOpen}
          onReassigned={() => onOpenChange(false)}
        />
      )}
      {log && writingLetter && <WriteLetterDialog log={{ id: log.id, media }} onClose={() => setWritingLetter(false)} />}
      {relogLetter && <RelogPrompt letter={relogLetter} onClose={() => setRelogLetter(null)} />}
    </>
  )
}
