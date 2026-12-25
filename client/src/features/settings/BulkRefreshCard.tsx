import { startBulkRefresh, type BulkRefreshResult } from "@/api/media"
import { Button } from "@/components/ui/button"
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import { useState } from "react"
import { JobStatusFeedback } from "./JobStatusFeedback"
import { useBackgroundJob } from "./useBackgroundJob"

const SCOPE_OPTIONS = [
    { value: "all", label: "All media types" },
    { value: "book", label: "Books" },
    { value: "movie", label: "Movies" },
    { value: "tv", label: "TV" },
    { value: "anime", label: "Anime" },
    { value: "manga", label: "Manga" },
    { value: "game", label: "Video Games" },
    { value: "boardgame", label: "Board Games" },
    { value: "music", label: "Music" },
] as const

export function BulkRefreshCard() {
    const [scope, setScope] = useState<string>("all")
    const [force, setForce] = useState(false)

    const {
        job,
        busy,
        serverMessage,
        lostTrack,
        announcement,
        start,
    } = useBackgroundJob<{ mediaType?: string; force: boolean }>({
        jobName: "media.bulkRefresh",
        startJob: startBulkRefresh,
        announcementNoun: "Refresh",
        fallbackErrorMessage: "Refresh failed",
    })

    const result = job?.status === "completed" ? (job.result as BulkRefreshResult | null) : null
    const truncated = result?.errorsTruncated ?? 0

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        if (busy) return
        void start({
            ...(scope !== "all" ? { mediaType: scope } : {}),
            force,
        })
    }

    return (
        <div className="rounded-xl border border-border bg-card p-4 shadow-paper">
            <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                    <h3 className="font-semibold text-foreground text-base">Refresh from providers</h3>
                    <p className="text-muted-foreground text-xs">
                        Update metadata and covers for logged items backed by external providers.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                    <Select value={scope} onValueChange={setScope} disabled={busy}>
                        <SelectTrigger aria-label="Media type scope" className="w-full sm:w-44">
                            <SelectValue placeholder="All media types" />
                        </SelectTrigger>
                        <SelectContent>
                            {SCOPE_OPTIONS.map((opt) => (
                                <SelectItem key={opt.value} value={opt.value}>
                                    {opt.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Button type="submit" variant="amber" disabled={busy}>
                        {busy ? "Refreshing…" : "Refresh library"}
                    </Button>
                </div>
            </form>

            <div className="mt-3">
                <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
                    <input
                        type="checkbox"
                        checked={force}
                        disabled={busy}
                        onChange={(e) => setForce(e.target.checked)}
                        className="rounded border-input accent-primary"
                    />
                    <span>Include recently refreshed items</span>
                </label>
                <p className="text-muted-foreground text-xs mt-1">
                    By default, items refreshed in the last 10 minutes are skipped.
                </p>
            </div>

            <JobStatusFeedback
                job={job}
                busy={busy}
                serverMessage={serverMessage}
                lostTrack={lostTrack}
                announcement={announcement}
                activeVerb="Refreshing"
                startingLabel="Starting refresh…"
                progressAriaLabel="Refresh progress"
                leavePageNote="You can leave this page; the refresh keeps going."
                fallbackErrorMessage="Refresh failed"
                lostTrackMessage="Lost track of that refresh. Check your library."
            />

            {/* RESULT SUMMARY CARD */}
            {result && (
                <div className="bg-card rounded-lg p-4 border border-border text-sm mt-4">
                    <h4 className="font-semibold text-foreground mb-2">Refresh Summary</h4>
                    {result.total === 0 ? (
                        <p className="text-muted-foreground text-xs">
                            No provider-backed items matched that filter.
                        </p>
                    ) : (
                        <>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 text-center">
                                <div className="p-2 bg-tag rounded text-tag-foreground">
                                    <span className="block text-xl font-bold tabular-nums">{result.refreshed}</span>
                                    Refreshed
                                </div>
                                <div className="p-2 bg-card border border-link/40 rounded text-link">
                                    <span className="block text-xl font-bold tabular-nums">{result.skipped}</span>
                                    Skipped
                                </div>
                                <div className={`p-2 rounded ${result.failed > 0 ? "bg-destructive/10 text-destructive" : "bg-muted text-muted-foreground"}`}>
                                    <span className="block text-xl font-bold tabular-nums">{result.failed}</span>
                                    Failed
                                </div>
                                <div className="p-2 bg-accent rounded text-accent-foreground">
                                    <span className="block text-xl font-bold tabular-nums">{result.total}</span>
                                    Total
                                </div>
                            </div>

                            {result.errors.length > 0 && (
                                <details className="mt-4">
                                    <summary className="cursor-pointer font-semibold text-destructive text-xs">
                                        Failed items ({result.failed})
                                    </summary>
                                    <ul className="mt-2 max-h-40 overflow-y-auto bg-card border rounded p-2 text-xs space-y-1">
                                        {result.errors.map((err, idx) => (
                                            <li key={`${err.mediaId}-${idx}`} className="break-words">
                                                <span className="font-medium text-foreground">{err.title}</span>
                                                <span className="text-muted-foreground"> — </span>
                                                <span className="text-destructive">{err.reason}</span>
                                            </li>
                                        ))}
                                    </ul>
                                    {truncated > 0 && (
                                        <p className="mt-2 text-xs text-muted-foreground">
                                            …and {truncated} more
                                        </p>
                                    )}
                                </details>
                            )}
                        </>
                    )}
                </div>
            )}
        </div>
    )
}
