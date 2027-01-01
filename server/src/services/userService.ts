import bcrypt from "bcryptjs"
import prisma from "@/prismaClient.js"
import { Prisma } from "@/db.js"
import { AppError } from "@/api/domain/error.js"
import { validateSchema, toCsv, safeFilenamePart, attachmentHeader } from "@/utilities.js"
import { demoService } from "@/services/demoService.js"
import { authService } from "@/services/authService.js"
import {
    changePasswordSchema, deleteAccountSchema, MAX_PREFS_BYTES, mergePreferences,
    preferencesPatchSchema, preferencesSchema, readPreferences, updateProfileSchema,
} from "@/schemas/userSchemas.js"
import * as repo from "@/repositories/userRepository.js"
import { sortEntriesNewestFirst } from "@/services/logEntries.js"

type MediaLike = {
    title: string; creator: string | null; year: number | null; provider: string | null; providerId: string | null
    description: string | null; imageUrl: string | null; details: unknown; subtype?: string | null; releaseDate?: Date | null; mediaType: { name: string } | null
}

const mediaJson = (m: MediaLike) => ({
    title: m.title, creator: m.creator, year: m.year, type: m.mediaType?.name ?? null,
    provider: m.provider, providerId: m.providerId, description: m.description, imageUrl: m.imageUrl,
    details: m.details, subtype: m.subtype ?? null, releaseDate: m.releaseDate ?? null,
})

function parseEdition(value: unknown): { format?: string; language?: string } | null {
    return value && typeof value === "object" && !Array.isArray(value) ? value as { format?: string; language?: string } : null
}

export class UserService {
    async getMe(userId: string) {
        const user = await repo.getUserProfile(userId)
        if (!user) throw new AppError("User not found", 404)
        return { ...user, preferences: readPreferences(user.preferences) }
    }

    async updateProfile(userId: string, body: unknown) {
        await demoService.ensureNotDemo(userId)
        const { displayName } = validateSchema(updateProfileSchema, body)
        const user = await repo.updateDisplayName(userId, displayName)
        return { ...user, preferences: readPreferences(user.preferences) }
    }

    async changePassword(userId: string, body: unknown) {
        await demoService.ensureNotDemo(userId)
        const { currentPassword, newPassword } = validateSchema(changePasswordSchema, body)
        const user = await repo.getUserWithPassword(userId)
        if (!user) throw new AppError("User not found", 404)
        // 403, not 401: the client treats 401 as an expired session
        if (!(await bcrypt.compare(currentPassword, user.password))) {
            throw new AppError("Current password is incorrect", 403)
        }
        const hash = await bcrypt.hash(newPassword, 12)
        return prisma.$transaction(async (tx) => {
            await repo.updatePassword(userId, hash, tx)
            await repo.deleteAllRefreshTokensForUser(userId, tx)
            return authService.issueSession(userId, tx)
        })
    }

    async getPreferences(userId: string) {
        return (await this.getMe(userId)).preferences
    }

    // Allowed on the demo account: harmless, and the demo reset wipes it anyway.
    async updatePreferences(userId: string, body: unknown) {
        if (Buffer.byteLength(JSON.stringify(body ?? null)) > MAX_PREFS_BYTES) {
            throw new AppError("Preferences payload too large (max 4 KB)", 413)
        }
        const patch = validateSchema(preferencesPatchSchema, body)
        const current = readPreferences(await repo.getPreferences(userId))
        const merged = validateSchema(preferencesSchema, mergePreferences(current, patch))
        if (Buffer.byteLength(JSON.stringify(merged)) > MAX_PREFS_BYTES) {
            throw new AppError("Preferences too large (max 4 KB)", 413)
        }
        await repo.setPreferences(userId, merged as Prisma.InputJsonValue)
        return merged
    }

    // Allowed on demo.
    async exportData(userId: string, format: "json" | "csv") {
        const user = await repo.getUserProfile(userId)
        if (!user) throw new AppError("User not found", 404)
        const data = await repo.getExportData(userId)
        const date = new Date().toISOString().slice(0, 10)
        const base = `media-tracker-${safeFilenamePart(user.username)}-${date}`
        const realBase = `media-tracker-${user.username}-${date}`
        const disposition = (ext: string) => attachmentHeader(`${base}.${ext}`, `${realBase}.${ext}`)

        if (format === "csv") {
            const header = ["title", "creator", "year", "type", "provider", "provider_id", "status", "rating", "notes", "logged_at", "entry_name", "entry_started_at", "entry_finished_at", "entry_note", "edition_format", "edition_language", "categories", "tags", "collections", "url"]
            const rows = data.logs.flatMap((l) => {
                const details = (l.media.details && typeof l.media.details === "object" ? l.media.details : {}) as Record<string, unknown>
                const mediaGenres = (l.media as { genres?: string[] }).genres
                const cats = Array.isArray(mediaGenres) && mediaGenres.length > 0
                    ? mediaGenres.join("; ")
                    : (Array.isArray(details.categories) ? details.categories.filter((c) => typeof c === "string").join("; ") : "")
                const logObj = l as { tags?: { tag?: { name: string }; name?: string }[]; collectionItems?: { collection?: { name: string } }[] }
                const rawTags = logObj.tags ?? []
                const tagsStr = rawTags.map((t) => t.tag?.name ?? t.name ?? "").filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })).join("; ")
                const rawCols = logObj.collectionItems ?? []
                const colsStr = rawCols.map((c) => c.collection?.name ?? "").filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" })).join("; ")
                const url = typeof details.url === "string" ? details.url : ""
                const entries = sortEntriesNewestFirst(l.entries)
                // One row per entry with the log's fields repeated; a log without entries is one row with empty entry columns
                const perEntry: (typeof entries[number] | null)[] = entries.length > 0 ? entries : [null]
                return perEntry.map((e) => {
                    const ed = e ? parseEdition(e.edition) : null
                    return [
                        l.media.title, l.media.creator, l.media.year, l.media.mediaType?.name ?? null,
                        l.media.provider, l.media.providerId, l.status, l.rating, l.notes,
                        l.logged_at.toISOString(),
                        e?.name ?? null,
                        e?.startedAt ? e.startedAt.toISOString().slice(0, 10) : null,
                        e?.finishedAt ? e.finishedAt.toISOString().slice(0, 10) : null,
                        e?.note ?? null,
                        ed?.format ?? null, ed?.language ?? null,
                        cats, tagsStr, colsStr, url,
                    ]
                })
            })
            return { body: toCsv([header, ...rows]), contentType: "text/csv; charset=utf-8", filename: `${base}.csv`, disposition: disposition("csv") }
        }

        const out = {
            exportedAt: new Date().toISOString(),
            version: 1,
            user: { username: user.username, displayName: user.displayName, created_at: user.created_at },
            preferences: readPreferences(user.preferences),
            mediaTypes: data.mediaTypes.map((t) => ({ name: t.name, created_at: t.created_at })),
            media: data.media.map((m) => ({ ...mediaJson(m), created_at: m.created_at })),
            collections: data.collections.map((c) => ({
                name: c.name,
                description: c.description,
                ranked: c.ranked,
                items: c.items.map((it) => ({
                    position: it.position,
                    title: it.log.media.title,
                    type: it.log.media.mediaType?.name ?? null,
                })),
            })),
            logs: data.logs.map((l) => {
                const logObj = l as { tags?: { tag?: { name: string }; name?: string }[] }
                const rawTags = logObj.tags ?? []
                const tagNames = rawTags.map((t) => t.tag?.name ?? t.name ?? "").filter(Boolean).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }))
                return {
                    status: l.status,
                    rating: l.rating,
                    notes: l.notes,
                    logged_at: l.logged_at,
                    entries: sortEntriesNewestFirst(l.entries).map((entry) => ({
                        startedAt: entry.startedAt,
                        finishedAt: entry.finishedAt,
                        progressEpisodes: entry.progressEpisodes,
                        progressChapters: entry.progressChapters,
                        progressVolumes: entry.progressVolumes,
                        playtimeMinutes: entry.playtimeMinutes ?? null,
                        name: entry.name,
                        note: entry.note,
                        edition: parseEdition(entry.edition),
                    })),
                    tags: tagNames,
                    // Only opened letters carry their text: an export must not unseal anything
                    letters: l.letters.map((letter) => ({
                        created_at: letter.created_at,
                        opensAt: letter.opensAt,
                        opensOnRelog: letter.opensOnRelog,
                        openedAt: letter.openedAt,
                        ...(letter.openedAt ? { body: letter.body } : {}),
                    })),
                    media: mediaJson(l.media),
                }
            }),
        }
        return { body: JSON.stringify(out, null, 2), contentType: "application/json; charset=utf-8", filename: `${base}.json`, disposition: disposition("json") }
    }

    async deleteAccount(userId: string, body: unknown) {
        await demoService.ensureNotDemo(userId)
        const user = await repo.getUserWithPassword(userId)
        if (!user) throw new AppError("User not found", 404)
        if (user.username === "system") throw new AppError("The system account cannot be deleted", 400)
        const { password, confirmUsername } = validateSchema(deleteAccountSchema, body)
        if (confirmUsername !== user.username) throw new AppError("Username does not match", 400)
        if (!(await bcrypt.compare(password, user.password))) throw new AppError("Password is incorrect", 403)
        await prisma.$transaction(async (tx) => { await repo.deleteUserById(userId, tx) })
    }
}

export const userService = new UserService()
