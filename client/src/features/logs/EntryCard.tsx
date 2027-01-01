import { useEffect, useId, useState } from "react"
import type { EntryInput } from "@/types/mainTypes"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { COMMON_LANGUAGES, entryDateError, entryDateErrors, formatSuggestions, getTodayString } from "@/lib/logEntries"
import { entryDatesText } from "@/lib/logView"
import { isChanged, isLongNote, type EntryCard as Card } from "@/lib/journalDraft"
import { useLimits } from "@/hooks/useLimits"

export type EntryMediaInfo = {
  mediaType?: { name?: string | null } | string | null
  subtype?: string | null
  details?: Record<string, unknown> | null
}

/** What progress an entry of this item tracks. */
function progressFields(media: EntryMediaInfo): { key: "progressEpisodes" | "progressChapters" | "progressVolumes"; label: string }[] {
  const type = (typeof media.mediaType === "string" ? media.mediaType : media.mediaType?.name)?.toLowerCase()
  if (type === "anime" || media.subtype === "season") return [{ key: "progressEpisodes", label: "Episodes watched" }]
  if (type === "manga") return [
    { key: "progressChapters", label: "Chapters read" },
    { key: "progressVolumes", label: "Volumes read" },
  ]
  return []
}

function mediaTypeKey(media: EntryMediaInfo): string | undefined {
  return (typeof media.mediaType === "string" ? media.mediaType : media.mediaType?.name)?.toLowerCase()
}

function formatHoursInput(minutes: number | null | undefined): string {
  return minutes != null ? String(Math.round((minutes / 60) * 10) / 10) : ""
}

function parseHoursToMinutes(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed === "") return null
  const h = Number(trimmed)
  return Number.isFinite(h) && h >= 0 ? Math.round(h * 60) : null
}

function progressText(d: EntryInput, media: EntryMediaInfo): string | null {
  const type = mediaTypeKey(media)
  const playtime =
    d.playtimeMinutes != null && d.playtimeMinutes > 0
      ? type !== "boardgame" && d.playtimeMinutes >= 60
        ? `${Math.round((d.playtimeMinutes / 60) * 10) / 10}h`
        : `${d.playtimeMinutes} min`
      : null
  const parts = [
    d.progressEpisodes != null ? `${d.progressEpisodes} eps` : null,
    d.progressChapters != null ? `${d.progressChapters} ch` : null,
    d.progressVolumes != null ? `${d.progressVolumes} vol` : null,
    playtime,
  ].filter(Boolean)
  return parts.length > 0 ? parts.join(" · ") : null
}

function GamePlaytimeInput({
  id,
  value,
  onChange,
}: {
  id: string
  value: number | null | undefined
  onChange: (minutes: number | null) => void
}) {
  const [hoursText, setHoursText] = useState(() => formatHoursInput(value))

  useEffect(() => {
    if (parseHoursToMinutes(hoursText) !== (value ?? null)) {
      setHoursText(formatHoursInput(value))
    }
    // Only resync when the underlying draft value changes externally (e.g. Discard)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  return (
    <div className="grid min-w-0 gap-4 sm:grid-cols-2">
      <div className="min-w-0">
        <label htmlFor={`${id}-playtime-hours`} className="block text-xs uppercase tracking-wider text-muted-foreground">Hours played</label>
        <input
          id={`${id}-playtime-hours`}
          type="number"
          step="0.1"
          min="0"
          inputMode="decimal"
          placeholder="e.g. 12.5"
          value={hoursText}
          onChange={(e) => {
            const raw = e.target.value
            setHoursText(raw)
            if (raw.trim() === "") {
              onChange(null)
              return
            }
            const minutes = parseHoursToMinutes(raw)
            if (minutes !== null) onChange(minutes)
          }}
          className="journal-field mt-1 block w-full min-w-0 py-1.5 text-base md:text-sm outline-none"
        />
      </div>
    </div>
  )
}

function BoardGamePlaytimeInput({
  id,
  value,
  onChange,
}: {
  id: string
  value: number | null | undefined
  onChange: (minutes: number | null) => void
}) {
  return (
    <div className="grid min-w-0 gap-4 sm:grid-cols-2">
      <div className="min-w-0">
        <label htmlFor={`${id}-playtime-min`} className="block text-xs uppercase tracking-wider text-muted-foreground">Playtime (min)</label>
        <input
          id={`${id}-playtime-min`}
          type="number"
          min="0"
          step="1"
          inputMode="numeric"
          placeholder="e.g. 90"
          value={value ?? ""}
          onChange={(e) => {
            const raw = e.target.value
            if (raw === "") {
              onChange(null)
              return
            }
            const m = Number(raw)
            if (Number.isFinite(m) && m >= 0) onChange(Math.floor(m))
          }}
          className="journal-field mt-1 block w-full min-w-0 py-1.5 text-base md:text-sm outline-none"
        />
      </div>
    </div>
  )
}

function PlaytimeField({
  id,
  type,
  value,
  onChange,
}: {
  id: string
  type: string | undefined
  value: number | null | undefined
  onChange: (minutes: number | null) => void
}) {
  if (type === "game") return <GamePlaytimeInput id={id} value={value} onChange={onChange} />
  if (type === "boardgame") return <BoardGamePlaytimeInput id={id} value={value} onChange={onChange} />
  return null
}

interface EntryCardProps {
  card: Card
  media: EntryMediaInfo
  expanded: boolean
  onToggleExpanded: () => void
  onChange: (draft: EntryInput) => void
  onEdit: () => void
  onDone: () => void
  onDiscard: () => void
  onDelete: () => void
  onUndo: () => void
  /** The create form has one card that can't be deleted. */
  canDelete?: boolean
}

export function EntryCard({
  card, media, expanded, onToggleExpanded, onChange, onEdit, onDone, onDiscard, onDelete, onUndo, canDelete = true,
}: EntryCardProps) {
  const id = useId()
  const limits = useLimits()
  const { draft } = card
  const type = mediaTypeKey(media)
  const changed = isChanged(card)
  const dateError = entryDateError(draft)
  const heading = draft.name?.trim() || null
  const dates = entryDatesText(draft)
  const progress = progressText(draft, media)
  const chips = [draft.edition?.format, draft.edition?.language].filter((c): c is string => Boolean(c))
  const long = isLongNote(draft.note)

  if (card.deleted) {
    return (
      <li className="min-w-0 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 text-sm text-muted-foreground [overflow-wrap:anywhere]">
            <span className="line-through">{heading ?? dates}</span> · Will be deleted on save
          </p>
          <Button type="button" size="sm" variant="outline" onClick={onUndo}>Undo</Button>
        </div>
      </li>
    )
  }

  if (card.editing) {
    const started = draft.startedAt ? draft.startedAt.slice(0, 10) : ""
    const finished = draft.finishedAt ? draft.finishedAt.slice(0, 10) : ""
    const today = getTodayString()
    const set = (patch: Partial<EntryInput>) => onChange({ ...draft, ...patch })
    const setEdition = (patch: NonNullable<EntryInput["edition"]>) => set({ edition: { ...(draft.edition ?? {}), ...patch } })
    const suggestions = formatSuggestions(media)
    const progressInputs = progressFields(media)
    const { started: startedError, finished: finishedError } = entryDateErrors(draft)

    return (
      <li className="min-w-0 space-y-4 py-2" aria-label={`Editing entry ${heading ?? dates}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">{card.isNew ? "New entry" : "Edit entry"}</p>
          {changed && <span className="rounded ring-1 ring-border px-1.5 py-0.5 text-xs text-muted-foreground">Unsaved</span>}
        </div>

        <div>
          <label htmlFor={`${id}-name`} className="block text-xs uppercase tracking-wider text-muted-foreground">Name</label>
          <input
            id={`${id}-name`}
            type="text"
            value={draft.name ?? ""}
            onChange={(e) => set({ name: e.target.value })}
            maxLength={limits.logs.entryNameMaxLength}
            className="journal-field font-display text-[20px] font-semibold mt-1 block w-full min-w-0 py-1 text-foreground placeholder:text-muted-foreground/60 outline-none"
            placeholder="The title you read or watched, or any label"
          />
        </div>

        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <div className="flex items-center justify-between">
              <label htmlFor={`${id}-started`} className="text-xs uppercase tracking-wider text-muted-foreground">Started</label>
              <button
                type="button"
                aria-label="Set start date to today"
                onClick={() => set({ startedAt: today })}
                className="rounded border border-input bg-transparent px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground"
              >
                Today
              </button>
            </div>
            <input
              id={`${id}-started`}
              type="date"
              value={started}
              max={today}
              onChange={(e) => set({ startedAt: e.target.value || null })}
              aria-describedby={startedError ? `${id}-started-error` : undefined}
              className="journal-field mt-1 block w-full min-w-0 py-1.5 text-base md:text-sm outline-none"
            />
            {startedError && <p id={`${id}-started-error`} className="mt-1 text-xs text-destructive">{startedError}</p>}
          </div>
          <div className="min-w-0">
            <div className="flex items-center justify-between">
              <label htmlFor={`${id}-finished`} className="text-xs uppercase tracking-wider text-muted-foreground">Finished</label>
              <button
                type="button"
                aria-label="Set finish date to today"
                onClick={() => set({ finishedAt: today })}
                className="rounded border border-input bg-transparent px-2 py-0.5 text-xs text-muted-foreground hover:text-foreground"
              >
                Today
              </button>
            </div>
            <input
              id={`${id}-finished`}
              type="date"
              value={finished}
              max={today}
              onChange={(e) => set({ finishedAt: e.target.value || null })}
              aria-describedby={finishedError ? `${id}-finished-error` : undefined}
              className="journal-field mt-1 block w-full min-w-0 py-1.5 text-base md:text-sm outline-none"
            />
            {finishedError && <p id={`${id}-finished-error`} className="mt-1 text-xs text-destructive">{finishedError}</p>}
          </div>
        </div>

        {progressInputs.length > 0 && (
          <div className="grid min-w-0 gap-4 sm:grid-cols-2">
            {progressInputs.map((p) => (
              <div key={p.key} className="min-w-0">
                <label htmlFor={`${id}-${p.key}`} className="block text-xs uppercase tracking-wider text-muted-foreground">{p.label}</label>
                <input
                  id={`${id}-${p.key}`}
                  type="number"
                  min={0}
                  value={draft[p.key] ?? ""}
                  onChange={(e) => set({ [p.key]: e.target.value === "" ? null : Math.max(0, Math.floor(Number(e.target.value))) })}
                  className="journal-field mt-1 block w-full min-w-0 py-1.5 text-base md:text-sm outline-none"
                />
              </div>
            ))}
          </div>
        )}

        <PlaytimeField
          id={id}
          type={type}
          value={draft.playtimeMinutes}
          onChange={(playtimeMinutes) => set({ playtimeMinutes })}
        />

        <div className="grid min-w-0 gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <label htmlFor={`${id}-format`} className="block text-xs uppercase tracking-wider text-muted-foreground">Format</label>
            <input
              id={`${id}-format`}
              type="text"
              list={suggestions.length > 0 ? `${id}-formats` : undefined}
              value={draft.edition?.format ?? ""}
              onChange={(e) => setEdition({ format: e.target.value })}
              maxLength={60}
              className="journal-field mt-1 block w-full min-w-0 py-1.5 text-base md:text-sm outline-none"
            />
            {suggestions.length > 0 && (
              <datalist id={`${id}-formats`}>
                {suggestions.map((f) => <option key={f} value={f} />)}
              </datalist>
            )}
          </div>
          <div className="min-w-0">
            <label htmlFor={`${id}-lang`} className="block text-xs uppercase tracking-wider text-muted-foreground">Language</label>
            <input
              id={`${id}-lang`}
              type="text"
              list={`${id}-languages`}
              value={draft.edition?.language ?? ""}
              onChange={(e) => setEdition({ language: e.target.value })}
              maxLength={35}
              className="journal-field mt-1 block w-full min-w-0 py-1.5 text-base md:text-sm outline-none"
            />
            <datalist id={`${id}-languages`}>
              {COMMON_LANGUAGES.map((l) => <option key={l} value={l} />)}
            </datalist>
          </div>
        </div>

        <div>
          <label htmlFor={`${id}-note`} className="block text-xs uppercase tracking-wider text-muted-foreground">Note</label>
          <textarea
            id={`${id}-note`}
            value={draft.note ?? ""}
            onChange={(e) => set({ note: e.target.value })}
            maxLength={limits.logs.entryNoteMaxLength}
            rows={4}
            className="mt-1 block w-full min-w-0 border-0 border-none bg-transparent font-display text-base leading-[1.7] max-h-72 min-h-24 resize-none overflow-y-auto [field-sizing:content] [overflow-wrap:anywhere] rounded-xs outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring placeholder:text-muted-foreground/60"
            placeholder="Thoughts on this time only (your main review stays on the Log tab)"
          />
          <div className="mt-1 text-right text-xs tabular-nums text-muted-foreground">
            {(draft.note?.length ?? 0)}/{limits.logs.entryNoteMaxLength}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          {canDelete ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="text-destructive hover:text-destructive hover:bg-destructive/10"
              onClick={onDelete}
            >
              Delete entry
            </Button>
          ) : <span />}
          <div className="flex items-center gap-2">
            {!card.isNew && changed && (
              <Button type="button" size="sm" variant="ghost" onClick={onDiscard}>
                Discard changes
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onDone}
              disabled={Boolean(dateError)}
            >
              Done
            </Button>
          </div>
        </div>
      </li>
    )
  }

  // Compact line when no name and no note
  if (!heading && !draft.note?.trim()) {
    return (
      <li className="min-w-0 py-1" aria-label={`Entry ${dates}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">{dates}</p>
            {progress && <span className="text-xs text-muted-foreground">· {progress}</span>}
            {chips.length > 0 && (
              <div className="flex flex-wrap items-center gap-1">
                {chips.map((c, i) => <span key={`${c}-${i}`} className="tag">{c}</span>)}
              </div>
            )}
            {changed && <span className="rounded ring-1 ring-border px-1.5 py-0.5 text-xs text-muted-foreground">Unsaved</span>}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-my-1.5 shrink-0"
            aria-label={`Edit entry ${dates}`}
            onClick={onEdit}
          >
            Edit
          </Button>
        </div>
      </li>
    )
  }

  return (
    <li className="min-w-0 space-y-2 py-1" aria-label={heading ? `Entry ${heading}` : `Entry ${dates}`}>
      {/* 1. Date line, with Edit at its right */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">{dates}</p>
          {progress && <span className="text-xs text-muted-foreground">· {progress}</span>}
          {changed && <span className="rounded ring-1 ring-border px-1.5 py-0.5 text-xs text-muted-foreground">Unsaved</span>}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-my-1.5 shrink-0"
          aria-label={`Edit entry ${heading ?? dates}`}
          onClick={onEdit}
        >
          Edit
        </Button>
      </div>

      {/* 2. Name */}
      {heading && <h4 className="font-display text-[20px] font-semibold [overflow-wrap:anywhere]">{heading}</h4>}

      {/* 3. Chips */}
      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {chips.map((c, i) => <span key={`${c}-${i}`} className="tag">{c}</span>)}
        </div>
      )}

      {/* 4. Note */}
      {draft.note?.trim() && (
        <div className="min-w-0">
          <div className="relative">
            <p
              id={`${id}-note-text`}
              className={cn(
                "font-display text-base leading-[1.7] max-w-[62ch] whitespace-pre-wrap [overflow-wrap:anywhere]",
                long && !expanded && "line-clamp-6"
              )}
            >
              {draft.note}
            </p>
            {long && !expanded && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-background to-transparent" />
            )}
          </div>
          {long && (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={`${id}-note-text`}
              onClick={onToggleExpanded}
              className="mt-1 text-xs text-link underline-offset-4 hover:underline"
            >
              {expanded ? "Show less" : "Continue reading"}
            </button>
          )}
        </div>
      )}
    </li>
  )
}
