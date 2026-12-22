import {
    startGoodreadsImport,
    startMalImport,
    startAniListImport,
    startSteamImport,
    startLetterboxdImport,
    ImportAlreadyRunningError,
} from "@/api/imports"
import { fetchApiKeysQueryOptions } from "@/queryOptions/fetchApiKeysQueryOptions"
import { ApiError } from "@/api/clientWrapper"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
    importAnnouncement,
    importStatusLabel,
    INITIAL_ANNOUNCED,
    type AnnouncedState,
    isRunning,
    isTerminal,
} from "@/lib/jobs"
import { fetchLogsQueryOptions } from "@/queryOptions/fetchLogsQueryOptions"
import { fetchMediasQueryOptions } from "@/queryOptions/fetchMediasQueryOptions"
import { fetchCollectionsQueryOptions } from "@/queryOptions/collectionQueryOptions"
import { fetchTagsQueryOptions } from "@/queryOptions/fetchTagsQueryOptions"
import type { ImportResult } from "@/types/imports"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"
import { fetchJobQueryOptions, fetchLatestJobQueryOptions } from "@/queryOptions/jobQueryOptions"

type ImportJobName = "import.goodreads" | "import.mal" | "import.anilist" | "import.steam" | "import.letterboxd"

function useImportJob<TInput>(
    jobName: ImportJobName,
    startImport: (input: TInput) => Promise<{ jobId: string }>,
    onStarted?: () => void,
) {
    const queryClient = useQueryClient()

    const [jobId, setJobId] = useState<string | null>(null)
    const [serverMessage, setServerMessage] = useState<string | null>(null)
    const [lostTrack, setLostTrack] = useState(false)
    const [announcement, setAnnouncement] = useState("")
    const resumedRef = useRef(false)
    const refreshedJobRef = useRef<string | null>(null)
    const announcedRef = useRef<AnnouncedState>(INITIAL_ANNOUNCED)

    // Resume: if the newest import job is still running, attach to it. Old finished summaries aren't shown.
    const latestQuery = useQuery({
        ...fetchLatestJobQueryOptions(jobName),
        staleTime: 0,
        gcTime: 0,
    })
    useEffect(() => {
        if (resumedRef.current || !latestQuery.data) return
        resumedRef.current = true
        const newest = latestQuery.data[0]
        if (newest && isRunning(newest.status)) setJobId(newest.id)
    }, [latestQuery.data])

    const jobQuery = useQuery({
        ...fetchJobQueryOptions(jobId),
        retry: (count, err) => !(err instanceof ApiError && err.status === 404) && count < 3,
        refetchInterval: (q) => (isTerminal(q.state.data?.status) ? false : 1000),
    })
    const job = jobId ? jobQuery.data : undefined
    const notFound = jobQuery.error instanceof ApiError && jobQuery.error.status === 404

    // Expired or unknown job: stop polling and tell the user where to look
    useEffect(() => {
        if (jobId && notFound) {
            setJobId(null)
            setLostTrack(true)
        }
    }, [jobId, notFound])

    // Refresh affected caches once per completed job
    useEffect(() => {
        if (job?.status === "completed" && refreshedJobRef.current !== job.id) {
            refreshedJobRef.current = job.id
            queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
            queryClient.invalidateQueries({ queryKey: fetchMediasQueryOptions().queryKey })
            queryClient.invalidateQueries({ queryKey: fetchCollectionsQueryOptions().queryKey })
            queryClient.invalidateQueries({ queryKey: fetchTagsQueryOptions().queryKey })
        }
    }, [job?.status, job?.id, queryClient])

    // Screen reader updates: status changes, and progress only at 25/50/75/100 %
    useEffect(() => {
        if (!job) return
        const { text, next } = importAnnouncement(announcedRef.current, job)
        announcedRef.current = next
        if (text) setAnnouncement(text)
    }, [job])

    const startMutation = useMutation({
        mutationFn: startImport,
        onSuccess: ({ jobId: id }) => {
            setJobId(id)
            setLostTrack(false)
            setServerMessage(null)
            onStarted?.()
        },
        onError: (error: Error) => {
            if (error instanceof ImportAlreadyRunningError) {
                // Attach to the import that is already running
                setJobId(error.jobId)
                setLostTrack(false)
                setServerMessage(null)
                return
            }
            setServerMessage(error.message || "Import failed")
        },
    })

    const busy = startMutation.isPending || (!!jobId && (!job || isRunning(job.status)))

    const start = async (input: TInput) => {
        if (busy) return
        // Starting a new import drops the previous job's summary
        setJobId(null)
        setServerMessage(null)
        await startMutation.mutateAsync(input).catch(() => undefined)
    }

    return {
        job,
        busy,
        serverMessage,
        setServerMessage,
        lostTrack,
        announcement,
        start,
    }
}

interface ImportJobCardProps<TInput> {
    title: string
    subtitle: string
    jobName: ImportJobName
    startImport: (input: TInput) => Promise<{ jobId: string }>
    onStarted?: () => void
    onSubmit: (start: (input: TInput) => Promise<void>) => void
    controls: (state: {
        busy: boolean
        setServerMessage: (message: string | null) => void
    }) => React.ReactNode
    extraHint?: React.ReactNode
}

function ImportJobCard<TInput>({
    title,
    subtitle,
    jobName,
    startImport,
    onStarted,
    onSubmit,
    controls,
    extraHint,
}: ImportJobCardProps<TInput>) {
    const {
        job,
        busy,
        serverMessage,
        setServerMessage,
        lostTrack,
        announcement,
        start,
    } = useImportJob(jobName, startImport, onStarted)

    const importResult = job?.status === "completed" ? (job.result as ImportResult | null) : null
    const truncated = importResult?.failuresTruncated ?? 0

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault()
        if (busy) return
        onSubmit(start)
    }

    return (
        <div className="rounded-xl border border-border bg-card p-4 shadow-paper">
            <form onSubmit={handleSubmit} className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                    <h3 className="font-semibold text-foreground text-base">{title}</h3>
                    <p className="text-muted-foreground text-xs">{subtitle}</p>
                </div>
                <div className="flex items-center gap-3">
                    {controls({ busy, setServerMessage })}
                </div>
            </form>

            {extraHint && <div className="mt-3">{extraHint}</div>}

            {/* Always-mounted live region so announcements are picked up */}
            <p role="status" aria-live="polite" className="sr-only">{announcement}</p>

            {/* Running state */}
            {busy && (
                <div className="mt-4">
                    <p className="text-muted-foreground text-sm">
                        {job ? importStatusLabel(job) : "Starting import…"}
                    </p>
                    {job?.status === "active" && (
                        <div
                            role="progressbar"
                            aria-label="Import progress"
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={Math.round(job.progress)}
                            className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted"
                        >
                            <div
                                className="h-full bg-primary transition-[width] motion-reduce:transition-none"
                                style={{ width: `${Math.min(100, Math.max(0, job.progress))}%` }}
                            />
                        </div>
                    )}
                    <p className="text-muted-foreground text-xs mt-2">
                        You can leave this page; the import keeps going.
                    </p>
                </div>
            )}

            {/* General Error Message */}
            {serverMessage && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                    {serverMessage}
                </p>
            )}

            {/* Job failed */}
            {job?.status === "failed" && (
                <p role="alert" className="mt-3 text-sm text-destructive">
                    {job.error || "Import failed"}
                </p>
            )}

            {/* Polling lost the job (expired / unknown) */}
            {lostTrack && (
                <p className="mt-3 text-sm text-muted-foreground">
                    Lost track of that import. Check your logs.
                </p>
            )}

            {/* RESULT REPORT CARD */}
            {importResult && (
                <div className="bg-card rounded-lg p-4 border border-border text-sm mt-4">
                    <h4 className="font-semibold text-foreground mb-2">Import Summary</h4>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 mb-4 text-center">
                        <div className="p-2 bg-tag rounded text-tag-foreground">
                            <span className="block text-xl font-bold tabular-nums">{importResult.imported}</span>
                            Imported
                        </div>
                        <div className="p-2 bg-card border border-link/40 rounded text-link">
                            <span className="block text-xl font-bold tabular-nums">{importResult.skipped}</span>
                            Skipped
                        </div>
                        <div className="p-2 bg-accent rounded text-accent-foreground">
                            <span className="block text-xl font-bold tabular-nums">{importResult.updated}</span>
                            Updated
                        </div>
                        <div className={`p-2 rounded ${importResult.failures.length > 0 ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground'}`}>
                            <span className="block text-xl font-bold tabular-nums">{importResult.failures.length}</span>
                            Failed
                        </div>
                    </div>

                    {/* Unmatched note when unmatched > 0 and not already in notes */}
                    {importResult.unmatched !== undefined &&
                        importResult.unmatched > 0 &&
                        (!importResult.notes || !importResult.notes.some(n => n.includes("couldn't be matched to TMDB"))) && (
                            <p className="text-xs text-muted-foreground mb-3">
                                {importResult.unmatched} films couldn&apos;t be matched to TMDB and were added by title.
                            </p>
                        )}

                    {/* Notes (e.g. entries without covers) */}
                    {importResult.notes && importResult.notes.length > 0 && (
                        <div className="mb-3 space-y-1 text-xs text-muted-foreground">
                            {importResult.notes.map((note, idx) => (
                                <p key={idx}>{note}</p>
                            ))}
                        </div>
                    )}

                    {/* DETAILED FAILURE LIST */}
                    {importResult.failures.length > 0 && (
                        <div className="mt-4">
                            <p className="font-semibold text-destructive mb-2">Error Details:</p>
                            <div className="max-h-40 overflow-y-auto bg-card border rounded p-2 text-xs">
                                <table className="w-full text-left">
                                    <thead>
                                        <tr className="border-b text-muted-foreground">
                                            <th className="py-1 w-12">Row</th>
                                            <th className="py-1">Title</th>
                                            <th className="py-1">Reason</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {importResult.failures.map((fail, idx) => (
                                            <tr key={idx} className="border-b last:border-0 hover:bg-destructive/10">
                                                <td className="py-1 text-muted-foreground tabular-nums align-top">{fail.row === -1 ? "-" : fail.row}</td>
                                                <td className="py-1 font-medium align-top break-words">
                                                    {fail.title}
                                                </td>
                                                <td className="py-1 text-destructive align-top break-words">
                                                    {fail.reason}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                    {truncated > 0 && (
                        <p className="mt-2 text-xs text-muted-foreground">…and {truncated} more</p>
                    )}
                </div>
            )}
        </div>
    )
}

interface FileImportCardProps {
    title: string
    formats: string
    accept: string
    jobName: "import.goodreads" | "import.mal" | "import.letterboxd"
    startImport: (file: File) => Promise<{ jobId: string }>
    extraHint?: React.ReactNode
}

function FileImportCard({
    title,
    formats,
    accept,
    jobName,
    startImport,
    extraHint,
}: FileImportCardProps) {
    const [selectedFile, setSelectedFile] = useState<File | null>(null)

    return (
        <ImportJobCard<File>
            title={title}
            subtitle={formats}
            jobName={jobName}
            startImport={startImport}
            onStarted={() => setSelectedFile(null)}
            onSubmit={(start) => {
                if (!selectedFile) return
                void start(selectedFile)
            }}
            extraHint={extraHint}
            controls={({ busy, setServerMessage }) => (
                <>
                    <input
                        type="file"
                        accept={accept}
                        aria-label={`${title} export file`}
                        onChange={(e) => {
                            if (e.target.files && e.target.files[0]) {
                                setSelectedFile(e.target.files[0])
                                setServerMessage(null)
                            }
                        }}
                        className="block w-full sm:w-72 text-sm text-muted-foreground
                            file:mr-4 file:py-2 file:px-4
                            file:rounded-md file:border-0
                            file:text-sm file:font-semibold
                            file:bg-tag file:text-tag-foreground
                            hover:file:bg-tag/70
                            border border-input rounded-md cursor-pointer"
                    />
                    <Button
                        type="submit"
                        variant="amber"
                        disabled={!selectedFile || busy}
                    >
                        {busy ? "Importing…" : "Upload"}
                    </Button>
                </>
            )}
        />
    )
}

function AniListImportCard() {
    const [username, setUsername] = useState("")
    const trimmed = username.trim()

    return (
        <ImportJobCard<string>
            title="AniList"
            subtitle="Public AniList username (anime & manga)"
            jobName="import.anilist"
            startImport={startAniListImport}
            onSubmit={(start) => {
                if (!trimmed) return
                void start(trimmed)
            }}
            controls={({ busy, setServerMessage }) => (
                <>
                    <Input
                        type="text"
                        value={username}
                        aria-label="AniList username"
                        placeholder="Username"
                        onChange={(e) => {
                            setUsername(e.target.value)
                            setServerMessage(null)
                        }}
                        className="w-full sm:w-72"
                    />
                    <Button
                        type="submit"
                        variant="amber"
                        disabled={!trimmed || busy}
                    >
                        {busy ? "Importing…" : "Import"}
                    </Button>
                </>
            )}
        />
    )
}

function SteamImportCard({
    hasSteamKey,
    showMissingKeyHint,
    showOptionalRawgHint,
    onNavigateToApiKeys,
}: {
    hasSteamKey: boolean
    showMissingKeyHint: boolean
    showOptionalRawgHint: boolean
    onNavigateToApiKeys?: () => void
}) {
    const [steamId, setSteamId] = useState("")
    const [includeUnplayed, setIncludeUnplayed] = useState(false)
    const trimmed = steamId.trim()

    const hint = showMissingKeyHint ? (
        <p className="text-xs text-muted-foreground">
            Steam import requires a Steam Web API key. Add one under{" "}
            <button
                type="button"
                onClick={onNavigateToApiKeys}
                className="text-primary underline hover:text-primary/80 rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                Settings → API Keys
            </button>
            .
        </p>
    ) : showOptionalRawgHint ? (
        <p className="text-xs text-muted-foreground">
            Optional: add a RAWG key in{" "}
            <button
                type="button"
                onClick={onNavigateToApiKeys}
                className="text-primary underline hover:text-primary/80 rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                Settings → API Keys
            </button>{" "}
            to also fetch game categories and release years.
        </p>
    ) : null

    return (
        <ImportJobCard<{ steamId: string; includeUnplayed: boolean }>
            title="Steam"
            subtitle="Public SteamID64, profile URL, or vanity name"
            jobName="import.steam"
            startImport={({ steamId: id, includeUnplayed: unplayed }) => startSteamImport(id, unplayed)}
            onSubmit={(start) => {
                if (!trimmed || !hasSteamKey) return
                void start({ steamId: trimmed, includeUnplayed })
            }}
            extraHint={
                <div className="space-y-2">
                    <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={includeUnplayed}
                            onChange={(e) => setIncludeUnplayed(e.target.checked)}
                            className="rounded border-input accent-primary"
                        />
                        <span>Include unplayed games as Wishlist</span>
                    </label>
                    {hint}
                </div>
            }
            controls={({ busy, setServerMessage }) => (
                <>
                    <Input
                        type="text"
                        value={steamId}
                        aria-label="Steam ID or profile name"
                        placeholder="SteamID64 or profile URL"
                        onChange={(e) => {
                            setSteamId(e.target.value)
                            setServerMessage(null)
                        }}
                        className="w-full sm:w-72"
                    />
                    <Button
                        type="submit"
                        variant="amber"
                        disabled={!trimmed || busy || !hasSteamKey}
                    >
                        {busy ? "Importing…" : "Import"}
                    </Button>
                </>
            )}
        />
    )
}

interface ImportsFormProps {
    onNavigateToApiKeys?: () => void
}

export function ImportsForm({ onNavigateToApiKeys }: ImportsFormProps = {}) {
    const { data: apiKeys } = useQuery(fetchApiKeysQueryOptions())
    const hasTmdbKey = apiKeys?.some(k => k.service === "tmdb")
    const hasNoTmdbKey = apiKeys !== undefined && !hasTmdbKey
    const hasSteamKey = apiKeys?.some(k => k.service === "steam") ?? false
    const hasNoSteamKey = apiKeys !== undefined && !hasSteamKey
    const hasRawgKey = apiKeys?.some(k => k.service === "rawg") ?? false
    const showOptionalRawgHint = hasSteamKey && !hasRawgKey

    const tmdbHint = hasNoTmdbKey ? (
        <p className="text-xs text-muted-foreground">
            No TMDB key found. Unmatched films won&apos;t have posters or details. Add one under{" "}
            <button
                type="button"
                onClick={onNavigateToApiKeys}
                className="text-primary underline hover:text-primary/80 rounded-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
                Settings → API Keys
            </button>
            .
        </p>
    ) : null

    return (
        <div className="space-y-4">
            {/* Info Text */}
            <div>
                <p className="text-muted-foreground text-sm">
                    Import your library from an export.
                </p>
                <p className="text-muted-foreground text-xs">
                    Imported items won&apos;t appear in the Medias tab.
                </p>
            </div>

            <div className="space-y-4">
                <FileImportCard
                    title="Goodreads"
                    formats=".csv"
                    accept=".csv"
                    jobName="import.goodreads"
                    startImport={startGoodreadsImport}
                />

                <FileImportCard
                    title="MyAnimeList"
                    formats=".xml or .xml.gz, anime or manga list"
                    accept=".xml,.gz,application/xml,application/gzip"
                    jobName="import.mal"
                    startImport={startMalImport}
                />

                <AniListImportCard />

                <SteamImportCard
                    hasSteamKey={hasSteamKey}
                    showMissingKeyHint={hasNoSteamKey}
                    showOptionalRawgHint={showOptionalRawgHint}
                    onNavigateToApiKeys={onNavigateToApiKeys}
                />

                <FileImportCard
                    title="Letterboxd"
                    formats=".zip (ratings, diary, watchlist, likes and your lists)"
                    accept=".zip,application/zip"
                    jobName="import.letterboxd"
                    startImport={startLetterboxdImport}
                    extraHint={tmdbHint}
                />
            </div>
        </div>
    )
}
