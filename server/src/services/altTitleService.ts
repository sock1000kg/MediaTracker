import prisma from "@/prismaClient.js"
import { DbClient } from "@/db.js"

export type AltTitleKind = "original" | "alternate"

export interface AltTitleInput {
    title: string
    kind?: AltTitleKind
    language?: string | null
}

export interface NormalizedAltTitle {
    title: string
    titleKey: string
    kind: AltTitleKind
    language: string | null
}

export const MAX_ALT_TITLES_PER_MEDIA = 25

export function altTitleKey(title: string): string {
    return title.trim().toLowerCase().replace(/\s+/g, " ")
}

export function collectAlternateTitles(
    candidates: Iterable<string | { title?: string | null; language?: string | null } | null | undefined>,
    opts: { exclude?: readonly (string | null | undefined)[]; max?: number } = {}
): Array<{ title: string; kind: "alternate"; language?: string }> {
    const max = opts.max ?? Infinity
    if (max <= 0) return []

    const seen = new Set<string>()
    for (const ex of opts.exclude ?? []) {
        if (typeof ex === "string") {
            const key = altTitleKey(ex)
            if (key) seen.add(key)
        }
    }

    const out: Array<{ title: string; kind: "alternate"; language?: string }> = []
    for (const raw of candidates) {
        if (out.length >= max) break
        if (!raw) continue

        const rawTitle = typeof raw === "string" ? raw : raw.title
        if (typeof rawTitle !== "string") continue
        const title = rawTitle.trim()
        if (!title) continue

        const key = altTitleKey(title)
        if (!key || seen.has(key)) continue
        seen.add(key)

        const rawLang = typeof raw === "string" ? null : raw.language
        const language = typeof rawLang === "string" && rawLang.trim() ? rawLang.trim() : undefined
        out.push(language ? { title, kind: "alternate", language } : { title, kind: "alternate" })
    }

    return out
}

export function normalizeAltTitles(
    canonicalTitle: string,
    inputs: readonly AltTitleInput[] | null | undefined,
    max = MAX_ALT_TITLES_PER_MEDIA
): NormalizedAltTitle[] {
    if (!inputs || inputs.length === 0 || max <= 0) return []

    const canonicalKey = altTitleKey(canonicalTitle)
    const byKey = new Map<string, NormalizedAltTitle>()

    for (const raw of inputs) {
        if (!raw || typeof raw.title !== "string") continue
        const title = raw.title.trim()
        if (!title) continue

        const key = altTitleKey(title)
        if (!key || key === canonicalKey) continue

        const kind: AltTitleKind = raw.kind === "original" ? "original" : "alternate"
        const language = typeof raw.language === "string" && raw.language.trim()
            ? raw.language.trim()
            : null

        const existing = byKey.get(key)
        if (!existing) {
            byKey.set(key, { title, titleKey: key, kind, language })
        } else {
            // Prefer "original" over "alternate" and preserve non-null language
            if (existing.kind !== "original" && kind === "original") {
                existing.kind = "original"
            }
            if (!existing.language && language) {
                existing.language = language
            }
        }
    }

    const originals: NormalizedAltTitle[] = []
    const alternates: NormalizedAltTitle[] = []
    for (const entry of byKey.values()) {
        if (entry.kind === "original") originals.push(entry)
        else alternates.push(entry)
    }

    return [...originals, ...alternates].slice(0, max)
}

export async function addMediaAltTitles(
    mediaId: string,
    canonicalTitle: string,
    inputs: readonly AltTitleInput[] | null | undefined,
    client: DbClient = prisma
): Promise<void> {
    const normalized = normalizeAltTitles(canonicalTitle, inputs)
    if (normalized.length === 0) return

    const existingCount = await client.mediaAltTitle.count({ where: { mediaId } })
    const remaining = MAX_ALT_TITLES_PER_MEDIA - existingCount
    if (remaining <= 0) return

    const toInsert = normalized.slice(0, remaining)
    await client.mediaAltTitle.createMany({
        data: toInsert.map((item) => ({
            mediaId,
            title: item.title,
            titleKey: item.titleKey,
            kind: item.kind,
            language: item.language,
        })),
        skipDuplicates: true,
    })
}

export function combineAltTitles(
    originalTitle: string | null | undefined,
    altTitles?: readonly AltTitleInput[] | null
): AltTitleInput[] {
    return [
        ...(originalTitle ? [{ title: originalTitle, kind: "original" as const }] : []),
        ...(altTitles ?? []),
    ]
}

export async function syncMediaAltTitles(
    mediaId: string,
    canonicalTitle: string,
    inputs: readonly AltTitleInput[] | null | undefined,
    opts: { replaceOriginal?: boolean; replaceAlternates?: boolean } = {},
    client: DbClient = prisma
): Promise<void> {
    const kindsToDelete: AltTitleKind[] = []
    if (opts.replaceOriginal) kindsToDelete.push("original")
    if (opts.replaceAlternates) kindsToDelete.push("alternate")

    if (kindsToDelete.length === 2) {
        await client.mediaAltTitle.deleteMany({ where: { mediaId } })
    } else if (kindsToDelete.length === 1) {
        await client.mediaAltTitle.deleteMany({
            where: { mediaId, kind: kindsToDelete[0] },
        })
    }

    await addMediaAltTitles(mediaId, canonicalTitle, inputs, client)
}

export async function clearMediaAltTitles(
    mediaId: string,
    client: DbClient = prisma
): Promise<void> {
    await client.mediaAltTitle.deleteMany({ where: { mediaId } })
}
