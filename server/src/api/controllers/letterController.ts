import { NextFunction, Request, Response } from "express"
import { requireUserId } from "@/api/controllers/requireUserId.js"
import { letterService } from "@/services/letterService.js"
import { idParamSchema } from "@/schemas/common.js"
import { validateSchema } from "@/utilities.js"

const letterId = (req: Request) => validateSchema(idParamSchema, req.params).id

export const getLetters = async (req: Request, res: Response, next: NextFunction) => {
    try { res.status(200).json(await letterService.getAll(requireUserId(req))) } catch (e) { next(e) }
}

export const getLetterSummary = async (req: Request, res: Response, next: NextFunction) => {
    try { res.status(200).json(await letterService.summary(requireUserId(req))) } catch (e) { next(e) }
}

export const createLetter = async (req: Request, res: Response, next: NextFunction) => {
    try { res.status(201).json(await letterService.create(requireUserId(req), req.body)) } catch (e) { next(e) }
}

export const openLetter = async (req: Request, res: Response, next: NextFunction) => {
    try { res.status(200).json(await letterService.open(requireUserId(req), letterId(req))) } catch (e) { next(e) }
}

export const deleteLetter = async (req: Request, res: Response, next: NextFunction) => {
    try {
        await letterService.delete(requireUserId(req), letterId(req))
        res.status(204).send()
    } catch (e) { next(e) }
}
