import { z } from "zod"

export const albumDetailsSchema = z.object({
    format: z.string().nullable().optional(),
    formatTags: z.array(z.string()).nullable().optional(),
}).strict()

export type AlbumDetails = z.infer<typeof albumDetailsSchema>

export const trackDetailsSchema = z.object({
    durationSec: z.number().nullable().optional(),
}).strict()

export type TrackDetails = z.infer<typeof trackDetailsSchema>
