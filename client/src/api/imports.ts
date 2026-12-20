import { ApiError, apiFetch } from "./clientWrapper";

/** Thrown when an import is already running; `jobId` is the running job to attach to. */
export class ImportAlreadyRunningError extends ApiError {
    jobId: string
    constructor(message: string, jobId: string) {
        super(message, 409, { message, jobId })
        this.name = "ImportAlreadyRunningError"
        this.jobId = jobId
    }
}

async function postImport(path: string, body: FormData | Record<string, unknown>): Promise<{ jobId: string }> {
    const isFormData = body instanceof FormData
    try {
        return await apiFetch<{ jobId: string }>(path, {
            method: 'POST',
            body: isFormData ? body : JSON.stringify(body),
            ...(isFormData ? {} : { headers: { 'Content-Type': 'application/json' } }),
        })
    } catch (e) {
        if (e instanceof ApiError && e.status === 409) {
            const jobId = (e.data as { jobId?: unknown } | undefined)?.jobId
            if (typeof jobId === "string") throw new ImportAlreadyRunningError(e.message, jobId)
        }
        throw e
    }
}

export async function startGoodreadsImport(file: File): Promise<{ jobId: string }> {
    const formData = new FormData()
    formData.append('file', file) // Must match the backend field name ("file")
    return postImport('/imports/goodreads', formData)
}

export async function startMalImport(file: File): Promise<{ jobId: string }> {
    const formData = new FormData()
    formData.append('file', file)
    return postImport('/imports/mal', formData)
}

export async function startLetterboxdImport(file: File): Promise<{ jobId: string }> {
    const formData = new FormData()
    formData.append('file', file)
    return postImport('/imports/letterboxd', formData)
}

export async function startAniListImport(username: string): Promise<{ jobId: string }> {
    return postImport('/imports/anilist', { username })
}

export async function startSteamImport(steamId: string, includeUnplayed: boolean): Promise<{ jobId: string }> {
    return postImport('/imports/steam', { steamId, includeUnplayed })
}
