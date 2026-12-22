import { Request } from "express"
import { AppError } from "@/api/domain/error.js"

export function requireUserId(req: Request): string {
    if (!req.userId) {
        throw new AppError("Unauthorized: missing userId", 401)
    }
    return req.userId
}
