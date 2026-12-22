import { NextFunction, Request, Response } from "express"
import { userService } from "@/services/userService.js"
import { CLEAR_COOKIE_OPTIONS, COOKIES_OPTIONS } from "@/api/controllers/authControllers.js"
import { requireUserId } from "@/api/controllers/requireUserId.js"
import { AppError } from "@/api/domain/error.js"

export const getMe = async (req: Request, res: Response, next: NextFunction) => {
    try { res.status(200).json(await userService.getMe(requireUserId(req))) } catch (e) { next(e) }
}

export const updateMe = async (req: Request, res: Response, next: NextFunction) => {
    try { res.status(200).json(await userService.updateProfile(requireUserId(req), req.body)) } catch (e) { next(e) }
}

export const changePassword = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { accessToken, refreshToken } = await userService.changePassword(requireUserId(req), req.body)
        res.cookie('refreshToken', refreshToken, COOKIES_OPTIONS)
        res.status(200).json({ accessToken })
    } catch (e) { next(e) }
}

export const getPreferences = async (req: Request, res: Response, next: NextFunction) => {
    try { res.status(200).json(await userService.getPreferences(requireUserId(req))) } catch (e) { next(e) }
}

export const updatePreferences = async (req: Request, res: Response, next: NextFunction) => {
    try { res.status(200).json(await userService.updatePreferences(requireUserId(req), req.body)) } catch (e) { next(e) }
}

export const exportMe = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const format = req.query.format ?? "json"
        if (format !== "json" && format !== "csv") throw new AppError("format must be json or csv", 400)
        const { body, contentType, disposition } = await userService.exportData(requireUserId(req), format)
        res.setHeader("Content-Type", contentType)
        res.setHeader("Content-Disposition", disposition)
        res.status(200).send(body)
    } catch (e) { next(e) }
}

export const deleteMe = async (req: Request, res: Response, next: NextFunction) => {
    try {
        await userService.deleteAccount(requireUserId(req), req.body)
        res.clearCookie('refreshToken', CLEAR_COOKIE_OPTIONS)
        res.status(204).send()
    } catch (e) { next(e) }
}
