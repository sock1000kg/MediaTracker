import { JobHandler } from "@/queue/types.js"
import { runSteamImport } from "@/services/imports/steamImportService.js"
import { AppError } from "@/api/domain/error.js"

export const steamImportHandler: JobHandler<"import.steam"> = async (ctx) => {
    if (ctx.userId == null) {
        throw new AppError("Import job requires a userId", 400)
    }
    return runSteamImport(
        ctx.userId,
        ctx.payload.steamId,
        ctx.payload.includeUnplayed,
        async (pct) => {
            await ctx.updateProgress(pct)
        }
    )
}
