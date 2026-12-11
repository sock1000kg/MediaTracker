import { usePreferences } from "@/hooks/usePreferences"
import { sortPrefsToCriteria } from "@/lib/preferences"
import EmptyState from "@/components/EmptyState"
import { EMPTY_LINES, pickLoadingLine } from "@/lib/whimsy"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { deleteLog, deleteWarningLog, editLog } from "@/api/logs"
import { fetchLogsQueryOptions } from "@/queryOptions/fetchLogsQueryOptions"
import { fetchMediaTypesQueryOptions } from "@/queryOptions/fetchMediaTypesQueryOptions"
import { unionCI } from "@/lib/filterValues"
import { PageBackdrop } from "@/components/media-view/PageBackdrop"
import { GroupHeading } from "@/components/media-view/GroupHeading"
import { ViewControls } from "@/components/media-view/ViewControls"
import { LogRow } from "@/components/logs/LogRow"
import { LogTile } from "@/components/logs/LogTile"
import { groupLogs, type GroupMode } from "@/lib/logView"
import { GroupFooter } from "@/components/media-view/GroupFooter"
import { useGroupReveal } from "@/hooks/useGroupReveal"
import { step } from "@/lib/logView"
import { LogJournalDialog, type JournalSave } from "@/components/logs/LogJournalDialog"
import { ConfirmDeleteDialog } from "@/components/dialogs/ConfirmDeleteDialog"
import { LettersDialog } from "@/components/letters/LettersDialog"
import { WaxSeal } from "@/components/letters/WaxSeal"
import { letterSummaryQueryOptions, lettersBaseKey } from "@/queryOptions/letterQueryOptions"

// --- NEW IMPORTS ---
import { DataControls } from "@/components/ui/DataControls" 
import { useDataFilter } from "@/hooks/useDataFilter"
import { AVAILABLE_SORT_FIELDS_LOGS, type SortCriterion, type SortField } from "@/types/sort"
import type { DialogName, Log } from "@/types/mainTypes"
import { logDateOf } from "@/lib/logEntries"
import { RATING_BUCKETS, getCategories, ratingBucket, readStoredString, sourceLabel, writeStoredString } from "@/lib/utils"
import { mediaChildrenBaseKey } from "@/queryOptions/fetchMediaChildrenQueryOptions"
import { fetchTagsQueryOptions } from "@/queryOptions/fetchTagsQueryOptions"

const VIEWS = ["list", "grid"] as const
type LogView = (typeof VIEWS)[number]
const GROUPS = ["month", "type", "none"] as const

//Helper function for the filters hook
const getLogSortValue = (log: Log, field: SortField) => {
  switch (field) {
      case "title": return log.media.title
      case "creator": return log.media.creator
      case "rating": return log.rating ?? null // missing ratings sort last in both directions
      case "date": return new Date(logDateOf(log)).getTime()
      case "pageCount": return Number((log.media.details as Record<string, unknown> | undefined)?.pageCount ?? 0)
      case "categories": {
          const cats = log.media.genres ?? (log.media.details as Record<string, unknown> | undefined)?.categories
          return Array.isArray(cats) ? cats.join(", ") : String(cats || "")
      }
      default: return ""
  }
}

//Filters hook config (module-level so references are stable)
const INITIAL_SORTS: SortCriterion[] = [
  { id: "date", field: "date", direction: "desc" }
]
const SEARCH_FIELDS = ["media.title", "media.creator"]

export default function LogsSection() {
  const [loadingLine] = useState(() => pickLoadingLine())
  const [openDialog, setOpenDialog] = useState<DialogName>(null)
  const [targetLog, setTargetLog] = useState<Log | null>(null)
  
  // View and grouping are purely visual, remembered per device
  const [view, setViewState] = useState<LogView>(() => readStoredString("logs.view", VIEWS, "list"))
  const [groupBy, setGroupByState] = useState<GroupMode>(() => readStoredString("logs.group", GROUPS, "month"))
  const setView = (v: LogView) => { setViewState(v); writeStoredString("logs.view", v) }
  const setGroupBy = (g: GroupMode) => { setGroupByState(g); writeStoredString("logs.group", g) }

  const queryClient = useQueryClient()
  
  // Fetch Data
  const { data: logs = [], error, isPending } = useQuery(fetchLogsQueryOptions())

  const [lettersOpen, setLettersOpen] = useState(false)
  const { data: letterSummary } = useQuery(letterSummaryQueryOptions())
  const readyLetters = letterSummary?.ready ?? 0

  // Mutations
  const deleteMutation = useMutation({
    mutationFn: deleteLog,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: fetchTagsQueryOptions().queryKey })
      // Its letters went with it
      queryClient.invalidateQueries({ queryKey: lettersBaseKey })
    },
  })

  const editMutation = useMutation({
    mutationFn: ({ log, save }: { log: Log; save: JournalSave }) => editLog({ id: log.id, ...save.log }, save.entries),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
      queryClient.invalidateQueries({ queryKey: mediaChildrenBaseKey })
      queryClient.invalidateQueries({ queryKey: fetchTagsQueryOptions().queryKey })
    },
  })

  // Case-insensitive unique categories, first spelling seen wins
  const uniqueCategories = useMemo(() => {
    const seen = new Map<string, string>()
    logs.forEach(l => (l.media.genres ?? getCategories(l.media.details)).forEach(c => {
      const key = c.toLowerCase()
      if (!seen.has(key)) seen.set(key, c)
    }))
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
  }, [logs])

  // Case-insensitive unique tags from loaded logs
  const uniqueTags = useMemo(() => {
    const seen = new Map<string, string>()
    logs.forEach(l => (l.tags ?? []).forEach(t => {
      const key = t.name.toLowerCase()
      if (!seen.has(key)) seen.set(key, t.name)
    }))
    return Array.from(seen.values()).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
  }, [logs])

  const hasUntagged = useMemo(() => logs.some(l => !l.tags || l.tags.length === 0), [logs])
  const tagFilterValues = useMemo(() => {
    if (uniqueTags.length === 0 && !hasUntagged) return []
    return [...uniqueTags, ...(hasUntagged ? ["No tags"] : [])]
  }, [uniqueTags, hasUntagged])

  // Filter config depends on the canonical category and tag spellings, so memoize it
  // (the hook's useMemo would otherwise recompute on every render)
  const filterConfig = useMemo(() => {
    const canonicalCat = new Map(uniqueCategories.map(c => [c.toLowerCase(), c]))
    const canonicalTag = new Map(uniqueTags.map(t => [t.toLowerCase(), t]))
    return [
      { id: "type", field: (log: Log) => log.media.mediaType.name },
      { id: "status", field: (log: Log) => log.status?.trim().toLowerCase() ?? null },
      { id: "category", field: (log: Log) => (log.media.genres ?? getCategories(log.media.details)).map(c => canonicalCat.get(c.toLowerCase()) ?? c) },
      {
        id: "tag",
        field: (log: Log) => {
          const userTags = log.tags ?? []
          if (userTags.length === 0) return ["No tags"]
          return userTags.map(t => canonicalTag.get(t.name.toLowerCase()) ?? t.name)
        }
      },
      { id: "source", field: (log: Log) => sourceLabel(log.media.provider) },
      { id: "rating", field: (log: Log) => ratingBucket(log.rating) },
    ]
  }, [uniqueCategories, uniqueTags])

  // Filters Hook
  // We pass the raw data ('logs') into the hook.
  // The hook gives us back 'processedData' (already filtered/sorted) and all the handlers.
  const {
    processedData: processedLogs,
    searchQuery, setSearchQuery,
    activeSorts, addSort, replaceSorts, removeSort, toggleSortDirection,
    activeFilters, toggleFilter,
    clearAll
  } = useDataFilter<Log>({
    data: logs,
    initialSorts: INITIAL_SORTS,
    searchFields: SEARCH_FIELDS,
    filterableFields: filterConfig,
    getSortValue: getLogSortValue
  })

  // Saved default sort: applied once when prefs load, unless the user already changed sorts
  const { prefs, isLoaded: prefsLoaded } = usePreferences()
  const sortsTouched = useRef(false)
  const defaultSortApplied = useRef(false)
  const markSorted = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => {
    sortsTouched.current = true
    fn(...a)
  }
  useEffect(() => {
    if (!prefsLoaded || defaultSortApplied.current) return
    defaultSortApplied.current = true
    const criteria = sortPrefsToCriteria(prefs.defaultSort?.logs)
    if (criteria && !sortsTouched.current) replaceSorts(criteria)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsLoaded, prefs.defaultSort?.logs])

  // Calculate options for the dropdowns (Type, Status)
  // Every available type (system + user), not only the ones that appear in the loaded logs. If the query is
  // loading or fails (e.g. a 404 for an empty list), `knownTypes` is [] and only the types in the data show.
  const { data: knownTypes = [] } = useQuery(fetchMediaTypesQueryOptions())
  const uniqueMediaTypes = useMemo(() =>
    unionCI(logs.map((l) => l.media.mediaType.name), knownTypes.map((t) => t.name)),
  [logs, knownTypes])

  const uniqueStatuses = useMemo(() => 
    Array.from(new Set(logs.map((l) => l.status?.trim().toLowerCase()))).filter((s): s is string => !!s).sort(), 
  [logs])

  const uniqueSources = useMemo(() =>
    Array.from(new Set(logs.map(l => sourceLabel(l.media.provider)))).sort(),
  [logs])

  const presentRatings = useMemo(() => {
    const present = new Set(logs.map(l => ratingBucket(l.rating)))
    return RATING_BUCKETS.filter(b => present.has(b))
  }, [logs])

  // Set of media IDs of parents still visible after filters/search: a child is only nested under a parent that matched
  const visibleParentMediaIds = useMemo(() => {
    const set = new Set<string>()
    for (const l of processedLogs) {
      if (l.media.id) set.add(l.media.id)
    }
    return set
  }, [processedLogs])

  // A child log whose parent is also visible is listed under that parent, not as its own top-level row
  const displayLogs = useMemo(() => {
    return processedLogs.filter((l) => {
      const parentId = l.media.parentId
      if (parentId && visibleParentMediaIds.has(parentId)) {
        return false
      }
      return true
    })
  }, [processedLogs, visibleParentMediaIds])

  // Grouping happens AFTER filters/sorts, so group order follows the sorted list
  const groups = useMemo(() => groupLogs(displayLogs, groupBy), [displayLogs, groupBy])

  // Per-group "Load more…": resets when filters, search or sorts change (and on view / group changes)
  const reveal = useGroupReveal(
    view, groupBy,
    JSON.stringify([searchQuery, activeSorts.map((s) => [s.field, s.direction]), activeFilters])
  )

  // --- Handlers (Dialogs) ---
  const handleDeleteClick = (log: Log) => {
    setTargetLog(log)
    setOpenDialog("deleteConfirm")
  }

  const handleEditClick = (log: Log) => {
    setTargetLog(log)
    setOpenDialog("logForm")
  }

  const handleTagClick = useCallback((tagName: string) => {
    if (!activeFilters["tag"]?.includes(tagName)) {
      toggleFilter("tag", tagName)
    }
  }, [activeFilters, toggleFilter])

  const logsThisYear = useMemo(() => {
    const year = new Date().getFullYear()
    return logs.filter((l) => new Date(l.logged_at).getFullYear() === year).length
  }, [logs])

  // Keep the open dialog's log live (e.g. collection ids) instead of showing the snapshot it opened with
  const liveTargetLog = targetLog ? (logs.find((l) => l.id === targetLog.id) ?? targetLog) : null

  return (
    <div className="relative isolate flex flex-col h-full overflow-hidden">
      <PageBackdrop page="logs" />
      {/* Header & Controls */}
      <div className="relative w-full px-4 sm:px-6 pt-4 sm:pt-6 pb-4">
        <div className="flex flex-col gap-4">
          
          {/* Title. Letters stays at the right of the title at every width; the count sits under the title */}
          <div>
            <div className="flex items-center justify-between gap-4">
              <h1 className="font-display text-3xl sm:text-4xl font-semibold">Your logs</h1>
              <button
                 type="button"
                 onClick={() => setLettersOpen(true)}
                 className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-border-strong bg-card px-3 text-sm font-medium hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
               >
                 <WaxSeal />
                 Letters
                 {readyLetters > 0 && (
                   <span className="min-w-5 rounded-full bg-primary px-1.5 text-xs leading-5 text-primary-foreground tabular-nums">
                     {readyLetters}<span className="sr-only"> ready</span>
                   </span>
                 )}
               </button>
            </div>
            {logs.length > 0 && (
                 <p className="mt-1 text-sm text-muted-foreground">
                   {logs.length} {logs.length === 1 ? "log" : "logs"} · {logsThisYear} this year
                 </p>
               )}
          </div>

          {/* Controls Area */}
          <div className="flex flex-col items-start gap-3">
            <div className="flex flex-wrap gap-2 items-center">
                <DataControls 
                    searchQuery={searchQuery}
                    setSearchQuery={setSearchQuery}
                    addSort={markSorted(addSort)}
                    activeSorts={activeSorts}
                    toggleSortDirection={markSorted(toggleSortDirection)}
                    removeSort={markSorted(removeSort)}
                    availableSorts={AVAILABLE_SORT_FIELDS_LOGS}
                    activeFilters={activeFilters}
                    toggleFilter={toggleFilter}
                    clearAll={clearAll}
                    filterOptions={[
                        { id: "type", label: "Type", values: uniqueMediaTypes, badgeColor: "stone" },
                        { id: "status", label: "Status", values: uniqueStatuses, badgeColor: "amber" },
                        ...(uniqueCategories.length > 0
                          ? [{ id: "category", label: "Category", values: uniqueCategories, badgeColor: "amber" as const, searchable: true }]
                          : []),
                        ...(tagFilterValues.length > 0
                          ? [{ id: "tag", label: "Tag", values: tagFilterValues, badgeColor: "stone" as const, searchable: true }]
                          : []),
                        { id: "source", label: "Source", values: uniqueSources, badgeColor: "blue" },
                        { id: "rating", label: "Rating", values: [...presentRatings], badgeColor: "stone" }
                    ]}
                    extraControls={
                      <ViewControls
                        view={view}
                        onView={setView}
                        group={groupBy}
                        onGroup={(g) => setGroupBy(g as GroupMode)}
                        groupAriaLabel="Group logs"
                        groupOptions={[{ value: "month", label: "Month" }, { value: "type", label: "Type" }, { value: "none", label: "None" }]}
                      />
                    }
                />
            </div>
          </div>
        </div>
      </div>

      {/* List Content */}
      <div className="relative flex-1 overflow-y-auto min-h-0 scrollbar-hide">
        {isPending && <p className="font-hand text-lg text-muted-foreground m-4 animate-pulse">{loadingLine}</p>}
        {error && <p className="mt-2 text-center text-sm m-4 text-destructive">{error.message}</p>}

        {!isPending && !(logs.length > 0) && (
            <EmptyState line={EMPTY_LINES.noLogs}>
              <p>Search for a media and create one!</p>
            </EmptyState>
        )}

        {!isPending && logs.length > 0 && !(processedLogs.length > 0) && (
             <EmptyState line={EMPTY_LINES.noMatch}>
                 <p>No logs match your filters.</p>
             </EmptyState>
        )}

        {!isPending && processedLogs.length > 0 && (
          <div className="px-4 sm:px-6 pb-10 pt-2">
            {groups.map((group) => {
              const { visible, remaining } = reveal.slice(group.key, group.logs)
              return (
                <section key={group.key} className="mb-6">
                  <GroupHeading label={group.label} expanded={reveal.isExpanded(group.key)} onCollapse={() => reveal.collapse(group.key)} headingRef={reveal.headingRef(group.key)} />
                  {view === "list" ? (
                    <ul ref={reveal.listRef(group.key)} className="flex flex-col gap-3">
                      {visible.map((log) => (
                        <LogRow key={log.id} log={log} onEdit={handleEditClick} onDelete={handleDeleteClick} onTagClick={handleTagClick} />
                      ))}
                    </ul>
                  ) : (
                    <ul ref={reveal.listRef(group.key)} className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] sm:grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-5 gap-y-7">
                      {visible.map((log) => (
                        <LogTile key={log.id} log={log} onEdit={handleEditClick} onDelete={handleDeleteClick} onTagClick={handleTagClick} />
                      ))}
                    </ul>
                  )}
                  <GroupFooter
                    total={group.logs.length} remaining={remaining} step={step(view, groupBy)}
                    expanded={reveal.isExpanded(group.key)} groupLabel={group.label}
                    onLoadMore={() => reveal.loadMore(group.key)}
                    onLoadAll={() => reveal.loadAll(group.key, group.logs.length)}
                    onCollapse={() => reveal.collapse(group.key)}
                  />
                </section>
              )
            })}
          </div>
        )}
      </div>

      {/* Dialogs */}
      {liveTargetLog && (
        <LogJournalDialog
          open={openDialog === "logForm"}
          onOpenChange={(isOpen) => setOpenDialog(isOpen ? "logForm" : null)}
          media={liveTargetLog.media}
          log={liveTargetLog}
          onSave={(save) => editMutation.mutateAsync({ log: liveTargetLog, save })}
        />
      )}

      {lettersOpen && <LettersDialog onClose={() => setLettersOpen(false)} />}

      <ConfirmDeleteDialog
        open={openDialog === "deleteConfirm"}
        onOpenChange={(isOpen) => setOpenDialog(isOpen ? "deleteConfirm" : null)}
        target={targetLog}
        onWarning={deleteWarningLog}
        onDelete={deleteMutation.mutateAsync}
      />
    </div>
  )
}