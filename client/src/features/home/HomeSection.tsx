import { useMemo, useState } from "react"
import { Link, useNavigate } from "react-router-dom"
import { useQuery } from "@tanstack/react-query"
import { AlertCircle, ArrowRight, Check, Pencil, Plus, RefreshCw, Settings } from "lucide-react"

import type { ActivityItem, ActivitySource } from "@/api/activity"
import { fetchRecentActivityQueryOptions } from "@/queryOptions/activityQueryOptions"
import { fetchLogsQueryOptions } from "@/queryOptions/fetchLogsQueryOptions"
import { useSearchLogging } from "@/hooks/useSearchLogging"
import { useEditLogMutation, useLiveLog } from "@/hooks/useLogMutations"
import { LogJournalDialog } from "@/features/logs"
import { PageShell } from "@/components/layout/PageShell"
import { Cover } from "@/components/media-view/Cover"
import { QueryErrorNotice } from "@/components/QueryErrorNotice"
import BlueDude from "@/components/BlueDude"
import SpeechBubble from "@/components/SpeechBubble"
import { Button } from "@/components/ui/button"
import { SegmentedControl } from "@/components/ui/segmented-control"
import { aspectForMedia, capitalise } from "@/lib/mediaView"
import { typeLabel } from "@/lib/statsView"
import { logDateOf, newestEntry } from "@/lib/logEntries"
import { pickLoadingLine } from "@/lib/whimsy"
import { cn } from "@/lib/utils"
import type { Log } from "@/types/mainTypes"

const SOURCE_ORDER: ActivitySource[] = ["listenbrainz", "steam", "anilist"]

const SOURCE_LABELS: Record<ActivitySource, string> = {
  listenbrainz: "ListenBrainz",
  steam: "Steam",
  anilist: "AniList",
}

const IN_PROGRESS_LIMIT = 8

type SourceFilter = "all" | ActivitySource

function entryProgressSnippet(log: Log): string | null {
  const entry = newestEntry(log.entries)
  if (!entry) return null
  const parts: string[] = []
  if (typeof entry.progressEpisodes === "number" && entry.progressEpisodes > 0) {
    parts.push(`Ep ${entry.progressEpisodes}`)
  }
  if (typeof entry.progressChapters === "number" && entry.progressChapters > 0) {
    parts.push(`Ch ${entry.progressChapters}`)
  }
  if (typeof entry.progressVolumes === "number" && entry.progressVolumes > 0) {
    parts.push(`Vol ${entry.progressVolumes}`)
  }
  return parts.length > 0 ? parts.join(" · ") : null
}

function ActivityRow({
  item,
  onOpen,
}: {
  item: ActivityItem
  onOpen: (item: ActivityItem) => void
}) {
  const aspect = aspectForMedia({
    mediaType: { name: item.mediaType },
    subtype: item.subtype,
  })
  const meta = [item.creator, item.year].filter(Boolean).join(" · ")

  return (
    <div className="flex items-center gap-3 sm:gap-4 rounded-xl border border-border bg-card p-3 sm:p-4 shadow-paper transition-colors hover:border-border-strong">
      <Cover id={item.id} title={item.title} imageUrl={item.imageUrl} aspect={aspect} size="row" />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <h3 className="truncate font-display text-base font-semibold text-foreground">{item.title}</h3>
          {item.alreadyLogged && (
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              <Check className="size-3" aria-hidden="true" />
              Logged
            </span>
          )}
        </div>
        {meta && <p className="truncate text-sm text-muted-foreground">{meta}</p>}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <span className="rounded-md bg-tag px-2 py-0.5 font-medium text-tag-foreground">
            {SOURCE_LABELS[item.source]}
          </span>
          <span>{item.subtitle}</span>
        </div>
      </div>
      <div className="shrink-0">
        {item.alreadyLogged ? (
          <Button variant="outline" size="sm" onClick={() => onOpen(item)}>
            <Pencil className="size-3.5" aria-hidden="true" />
            Edit
          </Button>
        ) : (
          <Button variant="amber" size="sm" onClick={() => onOpen(item)}>
            <Plus className="size-3.5" aria-hidden="true" />
            Log
          </Button>
        )}
      </div>
    </div>
  )
}

export default function HomeSection() {
  const navigate = useNavigate()
  const [loadingLine] = useState(() => pickLoadingLine())
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all")
  const [inProgressType, setInProgressType] = useState<string>("all")
  const [showLogged, setShowLogged] = useState(false)
  const [editingLog, setEditingLog] = useState<Log | null>(null)
  const [editOpen, setEditOpen] = useState(false)

  const logsQuery = useQuery(fetchLogsQueryOptions())
  const logs = useMemo(() => logsQuery.data ?? [], [logsQuery.data])

  const activityQueryOptions = fetchRecentActivityQueryOptions()
  const activityQuery = useQuery(activityQueryOptions)

  const { openLog, dialog: activityLogDialog } = useSearchLogging(logs, [activityQueryOptions.queryKey])
  const editMutation = useEditLogMutation({ extraInvalidate: [activityQueryOptions.queryKey] })
  const liveEditingLog = useLiveLog(editingLog, logs)

  const inProgressAll = useMemo(() => {
    return logs
      .filter((log) => (log.status ?? "").trim().toLowerCase() === "in progress")
      .sort((a, b) => {
        const da = Date.parse(logDateOf(a))
        const db = Date.parse(logDateOf(b))
        return (Number.isNaN(db) ? 0 : db) - (Number.isNaN(da) ? 0 : da)
      })
  }, [logs])

  const inProgressTypes = useMemo(() => {
    const counts = new Map<string, number>()
    for (const log of inProgressAll) {
      const name = (log.media.mediaType?.name ?? "").trim().toLowerCase()
      if (!name) continue
      counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name)
  }, [inProgressAll])

  const activeInProgressType =
    inProgressType !== "all" && !inProgressTypes.includes(inProgressType) ? "all" : inProgressType

  const inProgressFiltered = useMemo(() => {
    if (activeInProgressType !== "all") {
      return inProgressAll.filter(
        (log) => (log.media.mediaType?.name ?? "").trim().toLowerCase() === activeInProgressType
      )
    }
    // Round-robin across media types so one imported type (e.g. ongoing manga) does not crowd out everything else
    if (inProgressTypes.length <= 1) return inProgressAll
    const buckets = inProgressTypes.map((type) =>
      inProgressAll.filter((log) => (log.media.mediaType?.name ?? "").trim().toLowerCase() === type)
    )
    const mixed: Log[] = []
    for (let i = 0; mixed.length < inProgressAll.length; i++) {
      let added = false
      for (const bucket of buckets) {
        if (i < bucket.length) {
          mixed.push(bucket[i])
          added = true
        }
      }
      if (!added) break
    }
    return mixed
  }, [inProgressAll, inProgressTypes, activeInProgressType])

  const inProgressLogs = useMemo(
    () => inProgressFiltered.slice(0, IN_PROGRESS_LIMIT),
    [inProgressFiltered]
  )

  const sources = activityQuery.data?.sources
  const configuredSources = useMemo(() => {
    if (!sources) return []
    return SOURCE_ORDER.filter((s) => sources[s]?.configured && sources[s].status !== "unconfigured")
  }, [sources])

  const allUnconfigured = useMemo(() => {
    if (!sources) return false
    return SOURCE_ORDER.every((s) => sources[s]?.status === "unconfigured")
  }, [sources])

  const sourceIssues = useMemo(() => {
    if (!sources) return []
    return SOURCE_ORDER.filter((s) => sources[s]?.status === "error" || sources[s]?.status === "missing_key").map(
      (s) => ({ source: s, ...sources[s] })
    )
  }, [sources])

  const activeFilter: SourceFilter =
    sourceFilter !== "all" && !configuredSources.includes(sourceFilter) ? "all" : sourceFilter

  const visibleSourceIssues = useMemo(() => {
    if (activeFilter === "all") return sourceIssues
    return sourceIssues.filter((issue) => issue.source === activeFilter)
  }, [sourceIssues, activeFilter])

  const hasHealthySource =
    activeFilter !== "all"
      ? sources?.[activeFilter]?.status === "ok"
      : configuredSources.some((s) => sources?.[s]?.status === "ok")

  const allItems = useMemo(() => activityQuery.data?.items ?? [], [activityQuery.data?.items])

  const itemsForSource = useMemo(() => {
    if (activeFilter === "all") return allItems
    return allItems.filter((item) => item.source === activeFilter)
  }, [allItems, activeFilter])

  const visibleItems = useMemo(() => {
    if (showLogged) return itemsForSource
    return itemsForSource.filter((item) => !item.alreadyLogged)
  }, [itemsForSource, showLogged])

  const unloggedCount = useMemo(
    () => itemsForSource.filter((item) => !item.alreadyLogged).length,
    [itemsForSource]
  )
  const hiddenLoggedCount = itemsForSource.length - unloggedCount

  const openInProgressLog = (log: Log) => {
    setEditingLog(log)
    setEditOpen(true)
  }

  return (
    <PageShell title="Home">
      <div className="space-y-8">
        {/* In progress shelf */}
        {inProgressLogs.length > 0 && (
          <section aria-labelledby="home-in-progress-heading" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 id="home-in-progress-heading" className="font-display text-lg font-semibold">
                In progress
              </h2>
              {inProgressFiltered.length > IN_PROGRESS_LIMIT && (
                <Link
                  to={
                    activeInProgressType === "all"
                      ? "/homepage/logs?status=in+progress"
                      : `/homepage/logs?status=in+progress&type=${encodeURIComponent(activeInProgressType)}`
                  }
                  className="inline-flex items-center gap-1 text-sm font-medium text-link hover:underline"
                >
                  View all
                  <ArrowRight className="size-3.5" aria-hidden="true" />
                </Link>
              )}
            </div>
            {inProgressTypes.length > 1 && (
              <SegmentedControl
                ariaLabel="Filter in progress by media type"
                tone="card"
                value={activeInProgressType}
                onChange={setInProgressType}
                options={[
                  { value: "all", label: "All" },
                  ...inProgressTypes.map((t) => ({ value: t, label: typeLabel(t) })),
                ]}
              />
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
              {inProgressLogs.map((log) => {
                const progress = entryProgressSnippet(log)
                const typeLabel = capitalise(log.media.mediaType?.name ?? "")
                return (
                  <button
                    key={log.id}
                    type="button"
                    onClick={() => openInProgressLog(log)}
                    className="group flex items-start gap-3 rounded-xl border border-border bg-card p-2.5 text-left shadow-paper transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Cover
                      id={log.media.id}
                      title={log.media.title}
                      imageUrl={log.media.imageUrl}
                      aspect={aspectForMedia(log.media)}
                      size="row"
                    />
                    <div className="min-w-0 flex-1 space-y-1 pt-0.5">
                      <p className="line-clamp-2 font-display text-sm font-semibold leading-snug text-foreground group-hover:text-link">
                        {log.media.title}
                      </p>
                      {typeLabel && (
                        <p className="text-xs text-muted-foreground">{typeLabel}</p>
                      )}
                      {progress && (
                        <p className="text-xs font-medium text-foreground/80">{progress}</p>
                      )}
                    </div>
                  </button>
                )
              })}
            </div>
          </section>
        )}

        {/* Recent activity inbox */}
        <section aria-labelledby="home-recent-activity-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-2">
              <h2 id="home-recent-activity-heading" className="font-display text-lg font-semibold">
                Recent activity
              </h2>
              {!activityQuery.isPending && !allUnconfigured && !activityQuery.isError && (
                <span className="text-sm text-muted-foreground">
                  {unloggedCount} new
                </span>
              )}
            </div>

            {!allUnconfigured && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-muted-foreground select-none mr-1">
                  <button
                    id="home-show-logged"
                    type="button"
                    role="switch"
                    aria-checked={showLogged}
                    aria-label="Show logged"
                    onClick={() => setShowLogged((v) => !v)}
                    className={cn(
                      "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-border-strong transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                      showLogged ? "bg-primary border-primary" : "bg-muted"
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "pointer-events-none block size-3.5 rounded-full bg-card shadow-xs transition-transform",
                        showLogged ? "translate-x-4" : "translate-x-0.5"
                      )}
                    />
                  </button>
                  <span>Show logged</span>
                </label>

                <Button
                  variant="outline"
                  size="sm"
                  disabled={activityQuery.isFetching}
                  onClick={() => void activityQuery.refetch()}
                >
                  <RefreshCw
                    className={cn("size-3.5", activityQuery.isFetching && "animate-spin")}
                    aria-hidden="true"
                  />
                  Refresh
                </Button>
              </div>
            )}
          </div>

          {/* Source filter pills */}
          {!allUnconfigured && configuredSources.length > 0 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter activity by source">
              <Button
                variant="outline"
                size="sm"
                aria-pressed={activeFilter === "all"}
                className={cn(
                  "h-8 rounded-full px-3.5 text-xs font-normal",
                  activeFilter === "all"
                    ? "border-border-strong bg-card text-foreground font-semibold shadow-paper"
                    : "border-border bg-transparent text-muted-foreground"
                )}
                onClick={() => setSourceFilter("all")}
              >
                All
              </Button>
              {configuredSources.map((source) => (
                <Button
                  key={source}
                  variant="outline"
                  size="sm"
                  aria-pressed={activeFilter === source}
                  className={cn(
                    "h-8 rounded-full px-3.5 text-xs font-normal",
                    activeFilter === source
                      ? "border-border-strong bg-card text-foreground font-semibold shadow-paper"
                      : "border-border bg-transparent text-muted-foreground"
                  )}
                  onClick={() => setSourceFilter(source)}
                >
                  {SOURCE_LABELS[source]}
                </Button>
              ))}
            </div>
          )}

          {/* Partial source error / missing key notices */}
          {visibleSourceIssues.length > 0 && (
            <div role="status" className="space-y-2">
              {visibleSourceIssues.map((issue) => (
                <div
                  key={issue.source}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-sm text-foreground"
                >
                  <AlertCircle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <span className="flex-1 min-w-0">
                    <strong className="font-semibold">{SOURCE_LABELS[issue.source]}:</strong>{" "}
                    {issue.status === "missing_key"
                      ? issue.error ?? "Add a Steam API key in Settings → API Keys."
                      : issue.error ?? "Couldn't load recent activity."}
                  </span>
                  {issue.status === "missing_key" && (
                    <Link
                      to="/homepage/settings?tab=apiKeys"
                      className="text-xs font-semibold text-link hover:underline whitespace-nowrap"
                    >
                      Open API Keys →
                    </Link>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Loading */}
          {activityQuery.isPending && (
            <p className="py-6 font-hand text-lg text-muted-foreground animate-pulse">{loadingLine}</p>
          )}

          {/* Error */}
          {activityQuery.isError && (
            <QueryErrorNotice
              message={activityQuery.error?.message ?? "Couldn't load recent activity."}
              onRetry={() => void activityQuery.refetch()}
              isRetrying={activityQuery.isFetching}
            />
          )}

          {/* No handles configured */}
          {!activityQuery.isPending && !activityQuery.isError && allUnconfigured && (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-6 py-8 text-center shadow-paper">
              <div className="max-w-sm">
                <SpeechBubble>
                  Connect ListenBrainz, Steam, or AniList to see your recent activity here.
                </SpeechBubble>
              </div>
              <BlueDude size={64} mood="lookDown" />
              <p className="max-w-md text-sm text-muted-foreground">
                Nothing is logged automatically — review your recent listens, games, anime, and manga and log what you want in one click.
              </p>
              <Button variant="amber" size="sm" onClick={() => navigate("/homepage/settings?tab=user")}>
                <Settings className="size-3.5" aria-hidden="true" />
                Connect handles in Settings
              </Button>
            </div>
          )}

          {/* Caught up empty state */}
          {!activityQuery.isPending &&
            !activityQuery.isError &&
            !allUnconfigured &&
            visibleItems.length === 0 &&
            hasHealthySource && (
              <div className="rounded-xl border border-border bg-card px-6 py-8 text-center shadow-paper space-y-2">
                <p className="text-sm font-medium text-foreground">
                  You&apos;re all caught up — nothing new to log.
                </p>
                {!showLogged && hiddenLoggedCount > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {hiddenLoggedCount} already-logged {hiddenLoggedCount === 1 ? "item is" : "items are"} hidden. Toggle &ldquo;Show logged&rdquo; to view them.
                  </p>
                )}
              </div>
            )}

          {/* Items list */}
          {!activityQuery.isPending && !activityQuery.isError && visibleItems.length > 0 && (
            <div className="space-y-2.5">
              {visibleItems.map((item) => (
                <ActivityRow key={item.id} item={item} onOpen={(entry) => openLog(entry.mediaResult)} />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Dialog for logging/editing from Recent activity */}
      {activityLogDialog}

      {/* Dialog for editing from In progress shelf */}
      {liveEditingLog && (
        <LogJournalDialog
          open={editOpen}
          onOpenChange={setEditOpen}
          media={liveEditingLog.media}
          log={liveEditingLog}
          onSave={(save) => editMutation.mutateAsync({ log: liveEditingLog, save })}
        />
      )}
    </PageShell>
  )
}
