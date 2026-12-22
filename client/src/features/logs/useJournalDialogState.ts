import { useCallback, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import type { EntryInput, Log, LogStatus } from "@/types/mainTypes"
import type { Letter } from "@/types/letters"
import { lettersBaseKey, lettersQueryOptions } from "@/queryOptions/letterQueryOptions"
import { cleanEntry, hasEntryContent } from "@/lib/logStatus"
import { getTodayString } from "@/lib/logEntries"
import {
  applyStatusToCards,
  cardsFromEntries,
  entriesChange,
  firstEntryError,
  isLongNote,
  liveCards,
  newCard,
  type EntryCard as Card,
} from "@/lib/journalDraft"
import { useLimits } from "@/hooks/useLimits"
import type { JournalSave } from "./LogJournalDialog"

const tagNames = (log?: Log | null) => (log?.tags ?? []).map((t) => t.name)
const sameTags = (a: string[], b: string[]) => {
  if (a.length !== b.length) return false
  const x = a.map((s) => s.toLowerCase()).sort()
  const y = b.map((s) => s.toLowerCase()).sort()
  return x.every((v, i) => v === y[i])
}

interface UseJournalDialogStateOptions {
  log?: Log | null
  initialEntry?: EntryInput
  onSave: (save: JournalSave) => Promise<unknown>
  onOpenChange: (open: boolean) => void
}

export function useJournalDialogState({
  log,
  initialEntry,
  onSave,
  onOpenChange,
}: UseJournalDialogStateOptions) {
  const limits = useLimits()
  const queryClient = useQueryClient()
  const isEdit = Boolean(log)
  const today = getTodayString()

  const [status, setStatus] = useState<LogStatus | "">(() => log?.status ?? "")
  const [rating, setRating] = useState(() => (log?.rating != null ? String(log.rating) : ""))
  const [notes, setNotes] = useState(() => log?.notes ?? "")
  const [tags, setTags] = useState<string[]>(() => tagNames(log))
  const [cards, setCards] = useState<Card[]>(() => (log ? cardsFromEntries(log.entries) : [newCard({ ...initialEntry })]))
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [relogLetter, setRelogLetter] = useState<Letter | null>(null)

  const snapshot = useCallback(
    () =>
      JSON.stringify({
        status,
        rating,
        notes,
        tags: [...tags].map((t) => t.toLowerCase()).sort(),
        cards: cards.map((c) => ({ k: c.key, d: cleanEntry(c.draft), x: c.deleted })),
      }),
    [status, rating, notes, tags, cards]
  )
  const [initialSnapshot] = useState(snapshot)
  const dirty = snapshot() !== initialSnapshot

  const live = liveCards(cards)
  const atCap = live.length >= limits.logs.maxEntriesPerLog
  const createAddBlocked = !isEdit && cards.length >= 1
  const validationError = firstEntryError(cards)
  const ratingError =
    rating !== "" && (Number(rating) < 0 || Number(rating) > 100 || Number.isNaN(Number(rating)))
      ? "Rating must be between 0 and 100"
      : null
  const blocker = validationError ?? ratingError
  const longCards = live.filter((c) => isLongNote(c.draft.note))

  const requestClose = () => {
    if (saving) return
    if (dirty) setConfirmDiscard(true)
    else onOpenChange(false)
  }

  const patchCard = (key: string, patch: (c: Card) => Card) =>
    setCards((prev) => prev.map((c) => (c.key === key ? patch(c) : c)))

  const updateCardDraft = (key: string, draft: EntryInput) =>
    patchCard(key, (x) => ({ ...x, draft }))

  const editCard = (key: string) =>
    patchCard(key, (x) => ({ ...x, editing: true }))

  const doneCard = (key: string) =>
    patchCard(key, (x) => ({ ...x, editing: false }))

  const discardCard = (key: string) =>
    patchCard(key, (x) => ({ ...x, editing: false, draft: cardsFromEntries([x.saved!])[0].draft }))

  const deleteCard = (key: string) =>
    setCards((prev) => {
      const target = prev.find((x) => x.key === key)
      if (!target) return prev
      if (target.isNew) return prev.filter((x) => x.key !== key)
      return prev.map((x) => (x.key === key ? { ...x, deleted: true, editing: false } : x))
    })

  const undoCard = (key: string) =>
    patchCard(key, (x) => ({ ...x, deleted: false }))

  const changeStatus = (next: LogStatus) => {
    setStatus(next)
    setCards((prev) => applyStatusToCards(prev, next, today, { cap: limits.logs.maxEntriesPerLog, single: !isEdit }))
  }

  const addEntry = () => {
    setCards((prev) => [newCard({ startedAt: today }), ...prev])
    setStatus("in progress")
  }

  /** After a save that added an entry: was a letter waiting for exactly that? */
  const lookForRelogLetter = async (logId: string) => {
    try {
      await queryClient.invalidateQueries({ queryKey: lettersBaseKey })
      const letters = await queryClient.fetchQuery({ ...lettersQueryOptions(), staleTime: 0 })
      const waiting = Array.isArray(letters)
        ? letters.find((l) => l.logId === logId && l.opensOnRelog && l.state === "ready")
        : undefined
      if (waiting) setRelogLetter(waiting)
    } catch {
      // The save went through; the letter stays ready and the chip will say so
    }
  }

  const save = async () => {
    if (blocker || saving) return
    setSaving(true)
    setSaveError(null)
    try {
      if (log) {
        const changed: Partial<Log> = {}
        if (status && status !== log.status) changed.status = status
        if (rating !== (log.rating != null ? String(log.rating) : "")) {
          changed.rating = rating === "" ? null : Number(rating)
        }
        if (notes !== (log.notes ?? "")) changed.notes = notes
        if (!sameTags(tags, tagNames(log))) changed.tags = tags.map((name, i) => ({ id: `new-${i}`, name }))
        const entries = entriesChange(cards)
        if (Object.keys(changed).length > 0 || entries) {
          await onSave({ log: changed, ...(entries ? { entries } : {}) })
          // The page that saved refetches the logs; the letters are refreshed here
          if (entries?.create?.length) void lookForRelogLetter(log.id)
        }
      } else {
        const first = cards[0]?.draft
        await onSave({
          log: {
            ...(status ? { status } : {}),
            ...(rating !== "" ? { rating: Number(rating) } : {}),
            ...(notes !== "" ? { notes } : {}),
            ...(tags.length > 0 ? { tags: tags.map((name, i) => ({ id: `new-${i}`, name })) } : {}),
          },
          entry: hasEntryContent(first) ? cleanEntry(first) : null,
        })
      }
      onOpenChange(false)
    } catch (e: unknown) {
      setSaveError(e instanceof Error ? e.message : "Failed to save")
    } finally {
      setSaving(false)
    }
  }

  return {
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
  }
}
