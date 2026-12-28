import { describe, expect, it, beforeEach } from "@jest/globals"
import request from "supertest"
import app from "@/app.js"
import { prisma } from "@/tests/jest.setup.js"
import { findUserByUsername } from "@/repositories/authRepository.js"
import { findMediaTypeForUserOrGlobal } from "@/repositories/mediaTypeRepository.js"

async function registerAndLogin(username: string) {
    await request(app)
        .post("/auth/register")
        .send({ username, password: "StrongPass1!", displayName: "Tester", registerKey: process.env.REGISTER_KEY })
        .set("Content-Type", "application/json")

    const loginRes = await request(app)
        .post("/auth/login")
        .send({ username, password: "StrongPass1!" })
        .set("Content-Type", "application/json")

    return {
        token: loginRes.body.accessToken as string,
        userId: loginRes.body.user.id as string,
    }
}

function reassign(token: string, logId: string, body: Record<string, unknown>) {
    return request(app)
        .post(`/logs/${logId}/reassign`)
        .set("Authorization", `Bearer ${token}`)
        .send(body)
}

describe("Log reassignment (Change match…)", () => {
    let token: string
    let userId: string
    let systemUserId: string
    let movieTypeId: string
    let n = 0

    const suffix = () => `${Date.now()}_${++n}`

    const createMedia = async (provider: "tmdb" | "letterboxd", providerId: string, title = "A Movie") =>
        prisma.media.create({
            data: {
                title,
                year: 2024,
                provider,
                providerId,
                mediaTypeId: movieTypeId,
                userId: systemUserId,
            },
        })

    const addExternalId = (mediaId: string, provider: "tmdb" | "letterboxd", externalId: string) =>
        prisma.mediaExternalId.create({ data: { mediaId, provider, externalId } })

    const movieData = (sourceId: string, title = "Replacement", year = 2024) => ({
        title,
        mediaType: "movie",
        creator: null,
        year,
        description: null,
        source: "tmdb",
        sourceId,
        imageUrl: null,
    })

    beforeEach(async () => {
        const u = await registerAndLogin(`reassign_user_${suffix()}`)
        token = u.token
        userId = u.userId
        systemUserId = (await findUserByUsername("system", prisma))!.id
        movieTypeId = (await findMediaTypeForUserOrGlobal("movie", userId, prisma))!.id
    })

    it("moves a movie log to another TMDB movie, keeping entries, rating, review, tags, collections, and the letterboxd id", async () => {
        const old = await createMedia("tmdb", `movie-old-${suffix()}`)
        await addExternalId(old.id, "tmdb", old.providerId!)
        const letterboxdUri = `boxd.it/reassign-${suffix()}`
        await addExternalId(old.id, "letterboxd", letterboxdUri)

        const tag = await prisma.tag.create({ data: { userId, name: "keep me", nameKey: `keep-${suffix()}` } })
        const coll = await prisma.collection.create({ data: { userId, name: "Keepers", nameKey: `keepers-${suffix()}`, ranked: false } })

        const log = await prisma.userLogs.create({
            data: {
                userId,
                mediaId: old.id,
                status: "completed",
                rating: 88,
                notes: "A review",
                entries: { create: [{ startedAt: new Date("2024-01-01"), finishedAt: new Date("2024-01-02"), name: "First watch" }] },
                tags: { create: [{ tagId: tag.id }] },
                collectionItems: { create: [{ collectionId: coll.id, position: 0 }] },
            },
        })

        const newSourceId = `movie-new-${suffix()}`
        const res = await reassign(token, log.id, { mediaData: movieData(newSourceId) })
        expect(res.statusCode).toBe(200)
        expect(res.body.id).toBe(log.id)

        const target = await prisma.media.findFirstOrThrow({ where: { provider: "tmdb", providerId: newSourceId } })
        const moved = await prisma.userLogs.findUniqueOrThrow({
            where: { id: log.id },
            include: { entries: true, tags: true, collectionItems: true },
        })
        expect(moved.mediaId).toBe(target.id)
        expect(moved.rating).toBe(88)
        expect(moved.notes).toBe("A review")
        expect(moved.status).toBe("completed")
        expect(moved.entries).toHaveLength(1)
        expect(moved.tags.map(t => t.tagId)).toEqual([tag.id])
        expect(moved.collectionItems.map(c => c.collectionId)).toEqual([coll.id])

        // the letterboxd id moved; the old row keeps its own tmdb id and still exists
        const targetLetterboxd = await prisma.mediaExternalId.findMany({ where: { mediaId: target.id, provider: "letterboxd" } })
        expect(targetLetterboxd.map(e => e.externalId)).toContain(letterboxdUri)
        const oldTmdb = await prisma.mediaExternalId.findMany({ where: { mediaId: old.id, provider: "tmdb" } })
        expect(oldTmdb).toHaveLength(1)
        expect(await prisma.media.findUnique({ where: { id: old.id } })).not.toBeNull()
    })

    it("reassigns a bare letterboxd movie and deletes the orphaned row", async () => {
        const uri = `boxd.it/bare-${suffix()}`
        const bare = await createMedia("letterboxd", uri, "Bare Film")
        const log = await prisma.userLogs.create({
            data: { userId, mediaId: bare.id, status: "completed" },
        })

        const newSourceId = `movie-bare-${suffix()}`
        const res = await reassign(token, log.id, { mediaData: movieData(newSourceId, "Bare Film") })
        expect(res.statusCode).toBe(200)

        const target = await prisma.media.findFirstOrThrow({ where: { provider: "tmdb", providerId: newSourceId } })
        const moved = await prisma.userLogs.findUniqueOrThrow({ where: { id: log.id } })
        expect(moved.mediaId).toBe(target.id)
        expect(await prisma.media.findUnique({ where: { id: bare.id } })).toBeNull()

        const targetExt = await prisma.mediaExternalId.findMany({ where: { mediaId: target.id, provider: "letterboxd" } })
        expect(targetExt.map(e => e.externalId)).toContain(uri)
    })

    it("merges into the user's existing log when reassigning onto a movie they already logged", async () => {
        const old = await createMedia("tmdb", `movie-merge-old-${suffix()}`)
        const target = await createMedia("tmdb", `movie-merge-target-${suffix()}`, "Target Movie")
        await addExternalId(target.id, "tmdb", target.providerId!)

        const tagOld = await prisma.tag.create({ data: { userId, name: "old tag", nameKey: `oldtag-${suffix()}` } })
        const tagTarget = await prisma.tag.create({ data: { userId, name: "target tag", nameKey: `targettag-${suffix()}` } })
        const colOld = await prisma.collection.create({ data: { userId, name: "Old list", nameKey: `oldlist-${suffix()}`, ranked: false } })
        const colTarget = await prisma.collection.create({ data: { userId, name: "Target list", nameKey: `targetlist-${suffix()}`, ranked: false } })

        const oldLog = await prisma.userLogs.create({
            data: {
                userId,
                mediaId: old.id,
                status: "in_progress",
                rating: 40,
                notes: "Old review",
                entries: { create: [{ finishedAt: new Date("2023-01-01"), name: "Old entry" }] },
                tags: { create: [{ tagId: tagOld.id }] },
                collectionItems: { create: [{ collectionId: colOld.id, position: 0 }] },
            },
        })
        const targetLog = await prisma.userLogs.create({
            data: {
                userId,
                mediaId: target.id,
                status: "completed",
                rating: null,
                notes: "Target review",
                entries: { create: [{ finishedAt: new Date("2025-01-01"), name: "Target entry" }] },
                tags: { create: [{ tagId: tagTarget.id }] },
                collectionItems: { create: [{ collectionId: colTarget.id, position: 0 }] },
            },
        })

        const res = await reassign(token, oldLog.id, { mediaData: movieData(target.providerId!, target.title) })
        expect(res.statusCode).toBe(200)
        expect(res.body.id).toBe(targetLog.id)

        const logs = await prisma.userLogs.findMany({
            where: { userId, mediaId: target.id },
            include: { entries: true, tags: true, collectionItems: true },
        })
        expect(logs).toHaveLength(1)
        const merged = logs[0]
        expect(merged.id).toBe(targetLog.id)
        expect(await prisma.userLogs.findUnique({ where: { id: oldLog.id } })).toBeNull()
        expect(merged.entries).toHaveLength(2)
        expect(merged.tags.map(t => t.tagId).sort()).toEqual([tagOld.id, tagTarget.id].sort())
        expect(merged.collectionItems.map(c => c.collectionId).sort()).toEqual([colOld.id, colTarget.id].sort())
        expect(merged.notes).toBe("Target review")
        expect(merged.rating).toBe(40)
        // target's newest entry is newer, so its status wins
        expect(merged.status).toBe("completed")
        // old's review was not lost: it landed on the newest moved entry
        expect(merged.entries.find(e => e.name === "Old entry")!.note).toContain("Old review")
    })

    it("rejects a different media type (400) and another user's log (404)", async () => {
        const movie = await createMedia("tmdb", `movie-type-${suffix()}`)
        const log = await prisma.userLogs.create({ data: { userId, mediaId: movie.id, status: "completed" } })

        const crossType = await reassign(token, log.id, {
            mediaData: {
                ...movieData(`movie-cross-${suffix()}`),
                mediaType: "book",
            },
        })
        expect(crossType.statusCode).toBe(400)
        expect(crossType.body.message).toBe("Replacement item must be the same media type")

        const other = await registerAndLogin(`reassign_other_${suffix()}`)
        const otherRes = await reassign(other.token, log.id, { mediaData: movieData(`movie-other-${suffix()}`) })
        expect(otherRes.statusCode).toBe(404)
    })

    it("reassigns a bare steam game to a RAWG game, transfers the steam id, and deletes the orphan", async () => {
        const gameTypeId = (await findMediaTypeForUserOrGlobal("game", userId, prisma))!.id
        const steamAppId = `3527290_${suffix()}`
        const bareSteam = await prisma.media.create({
            data: {
                title: "PEAK",
                year: 2025,
                provider: "steam",
                providerId: steamAppId,
                mediaTypeId: gameTypeId,
                userId: systemUserId,
            },
        })
        const log = await prisma.userLogs.create({
            data: { userId, mediaId: bareSteam.id, status: "in_progress" },
        })

        const newSourceId = `peak-${suffix()}`
        const res = await reassign(token, log.id, {
            mediaData: {
                title: "PEAK",
                mediaType: "game",
                creator: null,
                year: 2025,
                description: null,
                source: "rawg",
                sourceId: newSourceId,
                imageUrl: null,
            },
        })
        expect(res.statusCode).toBe(200)

        const target = await prisma.media.findFirstOrThrow({ where: { provider: "rawg", providerId: newSourceId } })
        const moved = await prisma.userLogs.findUniqueOrThrow({ where: { id: log.id } })
        expect(moved.mediaId).toBe(target.id)
        expect(await prisma.media.findUnique({ where: { id: bareSteam.id } })).toBeNull()

        const targetExt = await prisma.mediaExternalId.findMany({ where: { mediaId: target.id, provider: "steam" } })
        expect(targetExt.map(e => e.externalId)).toContain(steamAppId)
    })

    it("reassigns a provider-media log to user-owned custom media without attaching import external IDs", async () => {
        const old = await createMedia("tmdb", `movie-to-custom-${suffix()}`)
        const letterboxdUri = `boxd.it/custom-target-${suffix()}`
        await addExternalId(old.id, "letterboxd", letterboxdUri)

        const customMovie = await prisma.media.create({
            data: {
                title: "My Custom Cut",
                year: 2024,
                provider: null,
                providerId: null,
                mediaTypeId: movieTypeId,
                userId,
            },
        })
        const log = await prisma.userLogs.create({
            data: { userId, mediaId: old.id, status: "completed", rating: 90 },
        })

        const res = await reassign(token, log.id, { mediaId: customMovie.id })
        expect(res.statusCode).toBe(200)
        expect(res.body.id).toBe(log.id)

        const moved = await prisma.userLogs.findUniqueOrThrow({ where: { id: log.id } })
        expect(moved.mediaId).toBe(customMovie.id)
        expect(moved.rating).toBe(90)

        // Import external IDs must NOT move onto custom media
        const customExt = await prisma.mediaExternalId.findMany({ where: { mediaId: customMovie.id } })
        expect(customExt).toHaveLength(0)

        // Reject wrong type custom media (400)
        const bookTypeId = (await findMediaTypeForUserOrGlobal("book", userId, prisma))!.id
        const customBook = await prisma.media.create({
            data: { title: "Wrong Type", provider: null, providerId: null, mediaTypeId: bookTypeId, userId },
        })
        const wrongTypeRes = await reassign(token, log.id, { mediaId: customBook.id })
        expect(wrongTypeRes.statusCode).toBe(400)
        expect(wrongTypeRes.body.message).toBe("Replacement item must be the same media type")

        // Reject non-owned custom media (404)
        const other = await registerAndLogin(`reassign_custom_other_${suffix()}`)
        const otherCustom = await prisma.media.create({
            data: { title: "Other User Movie", provider: null, providerId: null, mediaTypeId: movieTypeId, userId: other.userId },
        })
        const nonOwnedRes = await reassign(token, log.id, { mediaId: otherCustom.id })
        expect(nonOwnedRes.statusCode).toBe(404)
        expect(nonOwnedRes.body.message).toBe("Custom media not found")

        // Reject non-custom (provider) mediaId (404)
        const providerRes = await reassign(token, log.id, { mediaId: old.id })
        expect(providerRes.statusCode).toBe(404)
        expect(providerRes.body.message).toBe("Custom media not found")
    })
})
