import { completeChildrenForParent } from "@/services/childCompletionService.js"
import type { JobHandler } from "@/queue/types.js"

export const completeChildrenHandler: JobHandler<"children.complete"> = async ({ userId, payload }) => {
    if (!userId) return { created: 0, updated: 0, skipped: 0 }
    return await completeChildrenForParent(userId, payload.parentMediaId, {
        startedAt: payload.startedAt ? new Date(payload.startedAt) : null,
        finishedAt: payload.finishedAt ? new Date(payload.finishedAt) : null,
    })
}
