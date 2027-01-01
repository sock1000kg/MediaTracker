import { useState } from "react"
import type { QueryKey } from "@tanstack/react-query"
import { LogJournalDialog, type JournalSave } from "@/features/logs"
import { initialEntryOfResult, journalMediaOfResult } from "@/lib/journalDraft"
import { useCreateMediaAndLogMutation, useEditLogMutation, useLiveLog } from "@/hooks/useLogMutations"
import { findLogForResult } from "@/lib/utils"
import type { EntryInput, Log } from "@/types/mainTypes"
import type { MediaResult } from "@/types/search"

/**
 * Logging from a search result: opens the log dialog for a result (editing its log when one exists),
 * then creates the media + log or saves the edit, and refreshes logs, media and tags.
 * `extraInvalidate` lists further query keys a page shows logged state from (e.g. album tracks).
 */
export function useSearchLogging<T extends MediaResult>(logs: Log[], extraInvalidate: QueryKey[] = []) {
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<T>()
  const [parent, setParent] = useState<MediaResult>()
  const [targetLog, setTargetLog] = useState<Log | null>(null)
  const [initialEntryOverride, setInitialEntryOverride] = useState<EntryInput | undefined>()

  const createMutation = useCreateMediaAndLogMutation<T>({ extraInvalidate })

  const editMutation = useEditLogMutation({ extraInvalidate })

  /** Opens the dialog for `item`; `existing` overrides the log lookup, `parent` is the album/show it belongs to. */
  const openLog = (
    item: T,
    opts: { parent?: MediaResult; existing?: Log | null; initialEntry?: EntryInput } = {}
  ) => {
    setTarget(item)
    setParent(opts.parent)
    setTargetLog(opts.existing ?? findLogForResult(logs, item) ?? null)
    setInitialEntryOverride(opts.initialEntry)
    setOpen(true)
  }

  /** How many entries the user's log of `item` has (0 when it isn't logged). */
  const entryCountFor = (item: T): number => findLogForResult(logs, item)?.entryCount ?? 0

  const liveTargetLog = useLiveLog(targetLog, logs)

  const handleSubmit = async (save: JournalSave) => {
    if (liveTargetLog) return editMutation.mutateAsync({ log: liveTargetLog, save })
    if (!target) throw new Error("Cannot create log: Target media data is missing.")
    return createMutation.mutateAsync({ media: target, save, parent })
  }

  const dialog = target ? (
    <LogJournalDialog
      open={open}
      onOpenChange={setOpen}
      media={journalMediaOfResult(target, liveTargetLog?.media.id)}
      log={liveTargetLog}
      initialEntry={initialEntryOverride ?? initialEntryOfResult(target)}
      onSave={handleSubmit}
    />
  ) : null

  return { openLog, dialog, entryCountFor }
}
