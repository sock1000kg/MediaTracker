import { NextFunction, Request, Response } from "express"
import { mediaService, UpdateMediaServiceInput, CreateMediaAndLogServiceInput } from "@/services/mediaService.js"
import { mediaRefreshService } from "@/services/mediaRefreshService.js"
import { fetchProxiedImage } from "@/services/imageProxyService.js"
import { getQueue } from "@/queue/index.js"
import { idParamSchema } from "@/schemas/common.js"
import { createMediaSchema, updateMediaSchema, deleteMediaSchema, bulkRefreshMediaSchema } from "@/schemas/mediaSchemas.js"
import { rejectEntryKeys, rejectLogTitle } from "@/schemas/logSchemas.js"
import { createMediaAndLogSchema } from "@/schemas/search/searchSchemas.js"
import { AppError } from "@/api/domain/error.js"
import { validateSchema } from "@/utilities.js"
import { requireUserId } from "./requireUserId.js"

function rejectCustomMediaProvider(body: unknown) {
    const raw = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : null
    if (raw?.provider != null || raw?.source != null) {
        throw new AppError("Custom media can't have a provider", 400)
    }
    return raw
}

// Get all medias
export const getMedias = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const medias = await mediaService.getAll(userId)
        res.status(200).json(medias)
    } catch (error) {
        next(error)
    }
}

// Create media
export const createNewMedia = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        rejectCustomMediaProvider(req.body)
        const input = validateSchema(createMediaSchema, req.body)
        const media = await mediaService.create(userId, input)
        res.status(201).json(media)
    } catch (error) {
        next(error)
    }
}

// UPDATE media, mediaId is sent in params
export const updateExistingMedia = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const { id } = validateSchema(idParamSchema, req.params)
        const raw = rejectCustomMediaProvider(req.body)
        const parsed = validateSchema(updateMediaSchema, req.body)

        // The schema turns missing, emptied and invalid fields all into null, but only an emptied one should be
        // cleared. undefined keeps the stored value. Same rules as the update schemas in logSchemas.ts.
        const sent = <T extends string | number>(key: string, value: T | null): T | null | undefined => {
            if (value !== null && value !== "") return value
            const input = raw?.[key]
            const emptied = input === null || (typeof input === "string" && input.trim() === "")
            return emptied ? null : undefined
        }

        const input: UpdateMediaServiceInput = {
            ...parsed,
            creator: sent("creator", parsed.creator),
            year: sent("year", parsed.year),
            description: sent("description", parsed.description),
            imageUrl: sent("imageUrl", parsed.imageUrl),
        }

        const updated = await mediaService.update(userId, id, input)
        res.status(200).json(updated)
    } catch (error) {
        next(error)
    }
}

// Delete media, mediaId is sent in params
export const deleteExistingMedia = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const { id } = validateSchema(idParamSchema, req.params)
        const input = validateSchema(deleteMediaSchema, req.body)
        const result = await mediaService.delete(userId, id, input)
        res.status(200).json(result)
    } catch (error) {
        next(error)
    }
}

export const createMediaAndLog = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const body = typeof req.body === "object" && req.body !== null ? (req.body as Record<string, unknown>) : {}
        rejectEntryKeys(body.logData)
        rejectLogTitle(body.logData)
        const parsed = validateSchema(createMediaAndLogSchema, req.body)
        // The schema fills unsent fields with null; for an existing log only the fields that were sent may change
        const sent = new Set(Object.keys((body.logData ?? {}) as Record<string, unknown>))
        const input: CreateMediaAndLogServiceInput = {
            ...parsed,
            logData: {
                status: sent.has("status") ? parsed.logData.status : undefined,
                rating: sent.has("rating") ? parsed.logData.rating : undefined,
                notes: sent.has("notes") ? parsed.logData.notes : undefined,
                tags: parsed.logData.tags,
            },
        }
        const result = await mediaService.createMediaAndLog(userId, input)
        res.status(201).json(result)
    } catch (error) {
        next(error)
    }
}

export const getMediaChildren = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const { id } = validateSchema(idParamSchema, req.params)
        const children = await mediaService.getChildren(id, userId)
        res.status(200).json(children)
    } catch (error) {
        next(error)
    }
}

export const refreshMedia = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const { id } = validateSchema(idParamSchema, req.params)
        const result = await mediaRefreshService.refreshMedia(userId, id)
        res.status(200).json(result)
    } catch (error) {
        next(error)
    }
}

export const bulkRefreshMedia = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const input = validateSchema(bulkRefreshMediaSchema, req.body ?? {})
        const queue = getQueue()
        const recent = await queue.listJobs({ userId, name: "media.bulkRefresh", limit: 5 })
        const running = recent.find((j) => j.status === "queued" || j.status === "active")
        if (running) {
            res.status(409).json({
                message: "A bulk refresh is already running",
                jobId: running.id,
            })
            return
        }
        const { id } = await queue.enqueue(
            "media.bulkRefresh",
            { mediaType: input.mediaType, force: input.force },
            { userId, attempts: 1 }
        )
        res.status(202).json({ jobId: id })
    } catch (error) {
        next(error)
    }
}

export const proxyMediaImage = async (req: Request, res: Response, next: NextFunction) => {
    try {
        requireUserId(req)
        const rawUrl = req.query.url
        if (typeof rawUrl !== "string" || rawUrl.trim() === "") {
            throw new AppError("Missing url query parameter", 400)
        }
        const { buffer, contentType } = await fetchProxiedImage(rawUrl.trim())
        res.setHeader("Content-Type", contentType)
        res.setHeader("Cache-Control", "private, max-age=86400")
        res.setHeader("X-Content-Type-Options", "nosniff")
        res.status(200).send(buffer)
    } catch (error) {
        next(error)
    }
}
