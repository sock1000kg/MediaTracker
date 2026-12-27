import { importStatusLabel } from "@/lib/jobs"
import type { JobInfo } from "@/types/jobs"

interface JobStatusFeedbackProps {
    job: JobInfo | undefined
    busy: boolean
    serverMessage: string | null
    lostTrack: boolean
    announcement: string
    activeVerb: string
    startingLabel: string
    progressAriaLabel: string
    leavePageNote: string
    fallbackErrorMessage: string
    lostTrackMessage: string
}

export function JobStatusFeedback({
    job,
    busy,
    serverMessage,
    lostTrack,
    announcement,
    activeVerb,
    startingLabel,
    progressAriaLabel,
    leavePageNote,
    fallbackErrorMessage,
    lostTrackMessage,
}: JobStatusFeedbackProps) {
    return (
        <>
            {/* Always-mounted live region so announcements are picked up */}
            <p role="status" aria-live="polite" className="sr-only">{announcement}</p>

            {/* Running state */}
            {busy && (
                <div className="mt-4">
                    <p className="text-muted-foreground text-sm">
                        {job ? importStatusLabel(job, activeVerb) : startingLabel}
                    </p>
                    {job?.status === "active" && (
                        <div
                            role="progressbar"
                            aria-label={progressAriaLabel}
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
                        {leavePageNote}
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
                    {job.error || fallbackErrorMessage}
                </p>
            )}

            {/* Polling lost the job (expired / unknown) */}
            {lostTrack && (
                <p className="mt-3 text-sm text-muted-foreground">
                    {lostTrackMessage}
                </p>
            )}
        </>
    )
}
