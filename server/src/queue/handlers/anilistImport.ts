import { JobHandler } from "@/queue/types.js"
import { runAniListImport } from "@/services/imports/anilistImportService.js"
import { AppError } from "@/api/domain/error.js"

export const anilistImportHandler: JobHandler<"import.anilist"> = async (ctx) => {
    if (ctx.userId == null) {
        throw new AppError("Import job requires a userId", 400)
    }
    return runAniListImport(
        ctx.userId,
        ctx.payload.username,
        async (pct) => {
            await ctx.updateProgress(pct)
        }
    )
}
