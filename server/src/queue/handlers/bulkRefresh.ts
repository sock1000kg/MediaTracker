import { JobHandler } from "@/queue/types.js"
import { mediaRefreshService } from "@/services/mediaRefreshService.js"
import { AppError } from "@/api/domain/error.js"

export const bulkRefreshHandler: JobHandler<"media.bulkRefresh"> = async (ctx) => {
    if (ctx.userId == null) {
        throw new AppError("Bulk refresh job requires a userId", 400)
    }
    return mediaRefreshService.bulkRefreshMedia(
        ctx.userId,
        ctx.payload,
        async (pct) => {
            await ctx.updateProgress(pct)
        }
    )
}
