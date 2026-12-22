import { NextFunction, Request, Response } from "express"
import { logService } from "@/services/logService.js"
import { idParamSchema, uuidSchema } from "@/schemas/common.js"
import {
    createLogSchema,
    updateLogSchema,
    deleteLogSchema,
    reassignLogMediaSchema,
    rejectEntryKeys,
    rejectLogTitle,
} from "@/schemas/logSchemas.js"
import { entryInputSchema, updateEntrySchema } from "@/schemas/entrySchemas.js"
import { z } from "zod"
import { validateSchema } from "@/utilities.js"
import { requireUserId } from "./requireUserId.js"

// Get all logs
export const getLogs = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const logs = await logService.getAll(userId)
        res.status(200).json(logs)
    } catch (error) {
        next(error)
    }
}

//Create a log for userId
export const createNewLog = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        rejectEntryKeys(req.body)
        rejectLogTitle(req.body)
        const input = validateSchema(createLogSchema, req.body)
        const log = await logService.create(userId, input)
        res.status(201).json(log)
    } catch (error) {
        next(error)
    }
}

//Update a log, need userId and logId
export const updateExistingLog = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const { id } = validateSchema(idParamSchema, req.params)
        rejectEntryKeys(req.body)
        rejectLogTitle(req.body)
        const input = validateSchema(updateLogSchema, req.body)
        const updated = await logService.update(userId, id, input)
        res.status(200).json(updated)
    } catch (error) {
        next(error)
    }
}

// Delete a log for userId
export const deleteExistingLog = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const { id } = validateSchema(idParamSchema, req.params)
        const input = validateSchema(deleteLogSchema, req.body)
        const result = await logService.delete(userId, id, input)
        res.status(200).json(result)
    } catch (error) {
        next(error)
    }
}

// Reassign a log to another media item
export const reassignLogMedia = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const { id } = validateSchema(idParamSchema, req.params)
        const input = validateSchema(reassignLogMediaSchema, req.body)
        const log = await logService.reassignMedia(userId, id, input)
        res.status(200).json(log)
    } catch (error) {
        next(error)
    }
}

const entryParamsSchema = z.object({ id: uuidSchema, entryId: uuidSchema })

// Add an entry to a log
export const createLogEntry = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const { id } = validateSchema(idParamSchema, req.params)
        const input = validateSchema(entryInputSchema, req.body ?? {})
        const log = await logService.addEntry(userId, id, input)
        res.status(201).json(log)
    } catch (error) {
        next(error)
    }
}

// Edit an entry of a log
export const updateLogEntry = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const { id, entryId } = validateSchema(entryParamsSchema, req.params)
        const input = validateSchema(updateEntrySchema, req.body ?? {})
        const log = await logService.updateEntry(userId, id, entryId, input)
        res.status(200).json(log)
    } catch (error) {
        next(error)
    }
}

// Delete an entry of a log
export const deleteLogEntry = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        const { id, entryId } = validateSchema(entryParamsSchema, req.params)
        const log = await logService.deleteEntry(userId, id, entryId)
        res.status(200).json(log)
    } catch (error) {
        next(error)
    }
}
