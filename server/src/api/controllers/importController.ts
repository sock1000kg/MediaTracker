import { getQueue } from "@/queue/index.js"
import type { JobPayloads, UserImportJobName } from "@/queue/types.js"
import { parse } from "csv-parse/sync"
import { NextFunction } from "express"
import type { Request, Response } from "express"
import { z } from "zod"
import { decompressMalExport, parseMalExport } from "@/services/imports/malImportService.js"
import { unzipLetterboxdExport } from "@/services/imports/letterboxdImportService.js"
import { AppError } from "@/api/domain/error.js"
import { getUserApiKey as getRegistryUserApiKey } from "@/providers/auth.js"
import { requireUserId } from "./requireUserId.js"

const IMPORT_JOB = "import.goodreads" as const
const MAL_IMPORT_JOB = "import.mal" as const
const ANILIST_IMPORT_JOB = "import.anilist" as const
const STEAM_IMPORT_JOB = "import.steam" as const
const LETTERBOXD_IMPORT_JOB = "import.letterboxd" as const

const anilistImportBodySchema = z.object({
    username: z.string().trim().min(1).max(60).refine((v) => !/\s/.test(v)),
})

const steamImportBodySchema = z.object({
    steamId: z.string().trim().min(1).max(120),
    includeUnplayed: z.coerce.boolean().optional().default(false),
})

async function enqueueUserImport<N extends UserImportJobName>(
    res: Response,
    userId: string,
    jobName: N,
    payload: JobPayloads[N]
): Promise<void> {
    // One import at a time per user. A rare race between two simultaneous uploads is
    // acceptable because the import is idempotent (existing logs are skipped).
    const queue = getQueue()
    const recent = await queue.listJobs({ userId, name: jobName, limit: 5 })
    const running = recent.find((j) => j.status === "queued" || j.status === "active")
    if (running) {
        res.status(409).json({ message: "An import is already running", jobId: running.id })
        return
    }

    const { id } = await queue.enqueue(jobName, payload, {
        userId,
        attempts: 1,
        clearPayloadOnFinish: true,
    })
    res.status(202).json({ jobId: id })
}

type CsvCheck = { ok: true } | { ok: false; message: string }

// Cheap pre-flight check: only the header and the row count. Row validation stays in the job.
function checkGoodreadsCsv(buffer: Buffer): CsvCheck {
    let rows: Record<string, unknown>[]
    try {
        rows = parse(buffer, {
            columns: true,
            skip_empty_lines: true,
            trim: true,
            cast: true,
            bom: true,
        }) as Record<string, unknown>[]
    } catch {
        return { ok: false, message: "Couldn't read that CSV file" }
    }
    if (!Array.isArray(rows)) return { ok: false, message: "Couldn't read that CSV file" }
    if (rows.length === 0) return { ok: false, message: "The CSV has no rows" }
    if (!("Title" in rows[0]) || !("Author" in rows[0])) {
        return { ok: false, message: "This doesn't look like a Goodreads export (missing Title/Author columns)" }
    }
    return { ok: true }
}

export const importGoodReads = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)

        // Multer puts the file in req.file
        if (!req.file) {
            return res.status(400).json({ message: "No CSV file uploaded" })
        }

        const check = checkGoodreadsCsv(req.file.buffer)
        if (!check.ok) {
            return res.status(400).json({ message: check.message })
        }

        await enqueueUserImport(res, userId, IMPORT_JOB, {
            csv: req.file.buffer.toString("utf8"),
        })
    } catch (error) {
        next(error)
    }
}

export const importMal = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)

        if (!req.file) {
            return res.status(400).json({ message: "No XML file uploaded" })
        }

        let decompressed: Buffer
        try {
            decompressed = decompressMalExport(req.file.buffer)
            parseMalExport(decompressed)
        } catch (err) {
            if (err instanceof AppError) {
                return res.status(err.status).json({ message: err.message })
            }
            return res.status(400).json({ message: "This doesn't look like a MyAnimeList export" })
        }

        await enqueueUserImport(res, userId, MAL_IMPORT_JOB, {
            xml: decompressed.toString("utf8"),
        })
    } catch (error) {
        next(error)
    }
}

export const importLetterboxd = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)

        if (!req.file) {
            return res.status(400).json({ message: "No ZIP file uploaded" })
        }

        let files: ReturnType<typeof unzipLetterboxdExport>
        try {
            files = unzipLetterboxdExport(req.file.buffer)
        } catch (err) {
            if (err instanceof AppError) {
                return res.status(err.status).json({ message: err.message })
            }
            return res.status(400).json({
                message: "This doesn't look like a Letterboxd export (no watched/ratings/diary/watchlist CSV found)",
            })
        }

        await enqueueUserImport(res, userId, LETTERBOXD_IMPORT_JOB, { files })
    } catch (error) {
        next(error)
    }
}

export const importAnilist = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)

        const parsed = anilistImportBodySchema.safeParse(req.body ?? {})
        if (!parsed.success) {
            return res.status(400).json({ message: "Please enter a valid AniList username (1–60 characters, no spaces)" })
        }

        await enqueueUserImport(res, userId, ANILIST_IMPORT_JOB, { username: parsed.data.username })
    } catch (error) {
        next(error)
    }
}

export const importSteam = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)

        const parsed = steamImportBodySchema.safeParse(req.body ?? {})
        if (!parsed.success) {
            return res.status(400).json({ message: "Please enter a valid SteamID64, profile URL, or vanity name (1–120 characters)" })
        }

        try {
            await getRegistryUserApiKey("steam", userId)
        } catch (err) {
            if (err instanceof AppError && err.status === 404) {
                return res.status(400).json({ message: err.message })
            }
            throw err
        }

        await enqueueUserImport(res, userId, STEAM_IMPORT_JOB, {
            steamId: parsed.data.steamId,
            includeUnplayed: parsed.data.includeUnplayed,
        })
    } catch (error) {
        next(error)
    }
}
