import { ApiError } from "@/api/clientWrapper"
import {
    INITIAL_ANNOUNCED,
    JobAlreadyRunningError,
    importAnnouncement,
    isRunning,
    isTerminal,
    type AnnouncedState,
} from "@/lib/jobs"
import { fetchCollectionsQueryOptions } from "@/queryOptions/collectionQueryOptions"
import { fetchLogsQueryOptions } from "@/queryOptions/fetchLogsQueryOptions"
import { fetchMediasQueryOptions } from "@/queryOptions/fetchMediasQueryOptions"
import { fetchTagsQueryOptions } from "@/queryOptions/fetchTagsQueryOptions"
import { fetchJobQueryOptions, fetchLatestJobQueryOptions } from "@/queryOptions/jobQueryOptions"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"

export interface UseBackgroundJobOptions<TInput> {
    jobName: string
    startJob: (input: TInput) => Promise<{ jobId: string }>
    announcementNoun: string
    fallbackErrorMessage: string
    onStarted?: () => void
}

export function useBackgroundJob<TInput>({
    jobName,
    startJob,
    announcementNoun,
    fallbackErrorMessage,
    onStarted,
}: UseBackgroundJobOptions<TInput>) {
    const queryClient = useQueryClient()

    const [jobId, setJobId] = useState<string | null>(null)
    const [serverMessage, setServerMessage] = useState<string | null>(null)
    const [lostTrack, setLostTrack] = useState(false)
    const [announcement, setAnnouncement] = useState("")
    const resumedRef = useRef(false)
    const refreshedJobRef = useRef<string | null>(null)
    const announcedRef = useRef<AnnouncedState>(INITIAL_ANNOUNCED)

    // Resume: if the newest job is still running, attach to it. Old finished summaries aren't shown.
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

    // Expired or unknown job: stop polling and inform the user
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
        const { text, next } = importAnnouncement(announcedRef.current, job, announcementNoun)
        announcedRef.current = next
        if (text) setAnnouncement(text)
    }, [job, announcementNoun])

    const startMutation = useMutation({
        mutationFn: startJob,
        onSuccess: ({ jobId: id }) => {
            setJobId(id)
            setLostTrack(false)
            setServerMessage(null)
            onStarted?.()
        },
        onError: (error: Error) => {
            if (error instanceof JobAlreadyRunningError) {
                setJobId(error.jobId)
                setLostTrack(false)
                setServerMessage(null)
                return
            }
            setServerMessage(error.message || fallbackErrorMessage)
        },
    })

    const busy = startMutation.isPending || (!!jobId && (!job || isRunning(job.status)))

    const start = async (input: TInput) => {
        if (busy) return
        // Starting a new job drops the previous job's summary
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
