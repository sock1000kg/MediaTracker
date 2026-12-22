import { z } from "zod"
import { LIMITS } from "@/config/limits.js"

export const albumDetailsSchema = z.object({
    format: z.string().nullable().optional(),
    formatTags: z.array(z.string()).nullable().optional(),
}).strict()

export type AlbumDetails = z.infer<typeof albumDetailsSchema>

export const trackDetailsSchema = z.object({
    durationSec: z.number().nullable().optional(),
}).strict()

export type TrackDetails = z.infer<typeof trackDetailsSchema>

const emptyToUndefined = (val: unknown) => (val === "" ? undefined : val)

export const musicSearchQuerySchema = z.object({
    q: z.string("Missing query")
        .trim()
        .min(1, "Missing query")
        .max(LIMITS.search.queryMaxLength, `Search query must be at most ${LIMITS.search.queryMaxLength} characters`),
    page: z.preprocess(emptyToUndefined, z.coerce.number().int().positive().default(1)),
})
