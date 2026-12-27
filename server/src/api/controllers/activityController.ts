import { NextFunction, Request, Response } from "express"
import { requireUserId } from "@/api/controllers/requireUserId.js"
import { activityFeedService } from "@/services/activityFeedService.js"

export const getRecentActivity = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const userId = requireUserId(req)
        res.status(200).json(await activityFeedService.getRecentActivity(userId))
    } catch (err) {
        next(err)
    }
}
