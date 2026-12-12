import { describe, expect, it, beforeEach } from "@jest/globals"
import request from "supertest"
import app from "@/app.js"
import { prisma } from "@/tests/jest.setup.js"
import appPrisma from "@/prismaClient.js"
import { findUserByUsername } from "@/repositories/authRepository.js"
import { findMediaTypeForUserOrGlobal } from "@/repositories/mediaTypeRepository.js"
import { jest } from "@jest/globals"
import { getQueue, registerAllHandlers } from "@/queue/index.js"
import { MemoryQueue } from "@/queue/memoryQueue.js"
import { zipSync, strToU8 } from "fflate"
import {
    letterboxdImportService,
    LetterboxdImportService,
    type LetterboxdResolver,
    type LetterboxdResolvedMatch,
    letterboxdFilmKey,
} from "@/services/imports/letterboxdImportService.js"
import { SearchResult } from "@/schemas/search/searchSchemas.js"

const API = "/imports/letterboxd"
const queue = () => getQueue() as MemoryQueue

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

async function uploadLetterboxd(token: string, content: Buffer | string, filename = "export.zip") {
    const buf = Buffer.isBuffer(content) ? content : Buffer.from(content)
    return request(app)
        .post(API)
        .set("Authorization", `Bearer ${token}`)
        .attach("file", buf, filename)
}

async function importAndWait(token: string, content: Buffer | string, filename = "export.zip") {
    const res = await uploadLetterboxd(token, content, filename)
    expect(res.statusCode).toBe(202)
    expect(typeof res.body.jobId).toBe("string")
    await queue().drain()
    const job = await request(app).get(`/jobs/${res.body.jobId}`).set("Authorization", `Bearer ${token}`)
    return { jobId: res.body.jobId as string, job: job.body, status: job.statusCode }
}

describe("Media Import Routes (Letterboxd)", () => {
    let token: string
    let userId: string
    let systemUserId: string
    let movieTypeId: string

    const mockResolver: LetterboxdResolver = async (films) => {
        const map = new Map<string, SearchResult | null>()
        for (const f of films) {
            const key = letterboxdFilmKey(f.name, f.year)
            if (f.name.toLowerCase() === "unmatched film") {
                map.set(key, null)
            } else if (f.name.toLowerCase() === "inception") {
                map.set(key, {
                    mediaType: "movie",
                    title: "Inception",
                    creator: null,
                    year: "2010",
                    description: "A thief who steals corporate secrets...",
                    source: "tmdb",
                    sourceId: "movie-27205",
                    imageUrl: "https://image.tmdb.org/t/p/w342/inception.jpg",
                    genres: ["Action", "Science Fiction"],
                    details: null,
                })
            } else if (f.name.toLowerCase() === "dune: part two") {
                map.set(key, {
                    mediaType: "movie",
                    title: "Dune: Part Two",
                    creator: "Denis Villeneuve",
                    creators: [{ name: "Denis Villeneuve", role: "director" }],
                    year: "2024",
                    description: "Follow the mythic journey of Paul Atreides...",
                    source: "tmdb",
                    sourceId: "movie-693134",
                    imageUrl: "https://image.tmdb.org/t/p/w342/dune2.jpg",
                    genres: ["Science Fiction", "Adventure"],
                    details: null,
                })
            } else if (f.name.toLowerCase() === "fight club") {
                map.set(key, {
                    mediaType: "movie",
                    title: "Fight Club",
                    creator: null,
                    year: "1999",
                    description: "An insomniac office worker...",
                    source: "tmdb",
                    sourceId: "movie-550",
                    imageUrl: "https://image.tmdb.org/t/p/w342/fightclub.jpg",
                    genres: ["Drama"],
                    details: null,
                })
            } else if (f.name.toLowerCase() === "interstellar") {
                map.set(key, {
                    mediaType: "movie",
                    title: "Interstellar",
                    creator: null,
                    year: "2014",
                    description: "The adventures of a group of explorers...",
                    source: "tmdb",
                    sourceId: "movie-157336",
                    imageUrl: "https://image.tmdb.org/t/p/w342/interstellar.jpg",
                    genres: ["Adventure", "Drama", "Science Fiction"],
                    details: null,
                })
            } else if (f.name.toLowerCase() === "spirited away") {
                map.set(key, {
                    mediaType: "movie",
                    title: "Sen to Chihiro no Kamikakushi",
                    creator: "Hayao Miyazaki",
                    year: "2001",
                    description: "During her family's move to the suburbs...",
                    source: "tmdb",
                    sourceId: "movie-129",
                    imageUrl: "https://image.tmdb.org/t/p/w342/spiritedaway.jpg",
                    genres: ["Animation", "Family", "Fantasy"],
                    details: null,
                })
            } else {
                map.set(key, null)
            }
        }
        return map
    }

    beforeEach(async () => {
        registerAllHandlers()
        const u = await registerAndLogin(`boxd_user_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`)
        token = u.token
        userId = u.userId

        const sysUser = await findUserByUsername("system", prisma)
        systemUserId = sysUser!.id

        const mType = await findMediaTypeForUserOrGlobal("movie", userId, prisma)
        movieTypeId = mType!.id
    })

    it("imports movie logs with right status, rating and dates, counting imported/skipped/unmatched", async () => {
        const zipBytes = zipSync({
            "watched.csv": strToU8("Date,Name,Year,Letterboxd URI\n2024-01-10,Inception,2010,https://boxd.it/1sXg\n"),
            "ratings.csv": strToU8("Date,Name,Year,Letterboxd URI,Rating\n2024-01-12,Inception,2010,https://boxd.it/1sXg,4.5\n"),
            "watchlist.csv": strToU8("Date,Name,Year,Letterboxd URI\n2024-03-01,Dune: Part Two,2024,https://boxd.it/n0sC\n"),
        })

        const resolverSpy = jest.fn(mockResolver)
        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: resolverSpy }
            )
        })

        const { job, status } = await importAndWait(token, Buffer.from(zipBytes))
        expect(status).toBe(200)
        expect(job.status).toBe("completed")
        expect(job.result.imported).toBe(2)
        expect(job.result.skipped).toBe(0)
        expect(job.result.unmatched).toBe(0)

        // Verify Inception log
        const inceptionMedia = await prisma.media.findFirst({
            where: { provider: "tmdb", providerId: "movie-27205" },
        })
        expect(inceptionMedia).not.toBeNull()

        const inceptionLog = await prisma.userLogs.findUnique({
            where: { userId_mediaId: { userId, mediaId: inceptionMedia!.id } },
            include: { entries: true },
        })
        expect(inceptionLog).not.toBeNull()
        expect(inceptionLog!.status).toBe("completed")
        expect(inceptionLog!.rating).toBe(90) // 4.5 * 20
        expect(inceptionLog!.entries).toHaveLength(1)
        expect(inceptionLog!.entries[0].finishedAt?.toISOString().slice(0, 10)).toBe("2024-01-10")

        // Verify Dune log (watchlist-only -> wishlist, no rating, no entry)
        const duneMedia = await prisma.media.findFirst({
            where: { provider: "tmdb", providerId: "movie-693134" },
        })
        expect(duneMedia).not.toBeNull()

        const duneLog = await prisma.userLogs.findUnique({
            where: { userId_mediaId: { userId, mediaId: duneMedia!.id } },
            include: { entries: true },
        })
        expect(duneLog).not.toBeNull()
        expect(duneLog!.status).toBe("wishlist")
        expect(duneLog!.rating).toBeNull()
        expect(duneLog!.entries).toHaveLength(0)

        // Verify director creator role was persisted
        const duneCreators = await prisma.mediaCreator.findMany({
            where: { mediaId: duneMedia!.id },
            include: { creator: true },
        })
        expect(duneCreators).toHaveLength(1)
        expect(duneCreators[0].role).toBe("director")
        expect(duneCreators[0].creator.name).toBe("Denis Villeneuve")
    })

    it("re-importing the same ZIP calls resolver with empty list, creates no new media or logs, and reports skipped", async () => {
        const zipBytes = zipSync({
            "watched.csv": strToU8("Date,Name,Year,Letterboxd URI\n2024-01-10,Interstellar,2014,https://boxd.it/interstellar_reimport\n"),
            "ratings.csv": strToU8("Date,Name,Year,Letterboxd URI,Rating\n2024-01-12,Interstellar,2014,https://boxd.it/interstellar_reimport,4.5\n"),
        })

        const firstResolver = jest.fn(mockResolver)
        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: firstResolver }
            )
        })

        // First import
        const first = await importAndWait(token, Buffer.from(zipBytes))
        expect(first.job.result.imported).toBe(1)
        expect(firstResolver).toHaveBeenCalledWith(
            expect.arrayContaining([expect.objectContaining({ name: "Interstellar" })]),
            userId
        )

        // Second import of same ZIP
        const secondResolver = jest.fn(mockResolver)
        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: secondResolver }
            )
        })

        const second = await importAndWait(token, Buffer.from(zipBytes))
        expect(second.job.result.imported).toBe(0)
        expect(second.job.result.skipped).toBe(1)

        // Re-import called resolver with empty list because film was found in catalogue
        expect(secondResolver).toHaveBeenCalledWith([], userId)
    })

    it("reuses movie already in catalogue as source: 'tmdb' (logged from search) and attaches letterboxd external id", async () => {
        // Pre-create Fight Club as if logged from search
        const existingMovie = await prisma.media.create({
            data: {
                title: "Fight Club",
                year: 1999,
                provider: "tmdb",
                providerId: "movie-550",
                mediaTypeId: movieTypeId,
                userId: systemUserId,
            },
        })
        await prisma.mediaExternalId.create({
            data: {
                mediaId: existingMovie.id,
                provider: "tmdb",
                externalId: "movie-550",
            },
        })

        const zipBytes = zipSync({
            "watched.csv": strToU8("Date,Name,Year,Letterboxd URI\n2024-05-01,Fight Club,1999,https://boxd.it/2a1W\n"),
        })

        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: mockResolver }
            )
        })

        const { job } = await importAndWait(token, Buffer.from(zipBytes))
        expect(job.result.imported).toBe(1)

        // Check that the user log links to the existing movie
        const userLog = await prisma.userLogs.findUnique({
            where: { userId_mediaId: { userId, mediaId: existingMovie.id } },
        })
        expect(userLog).not.toBeNull()

        // Check that the existing movie now has the letterboxd external id
        const extIds = await prisma.mediaExternalId.findMany({
            where: { mediaId: existingMovie.id },
        })
        const hasLetterboxd = extIds.some(
            x => x.provider === "letterboxd" && x.externalId === "boxd.it/2a1W"
        )
        expect(hasLetterboxd).toBe(true)
    })

    it("stores a film the resolver cannot match with source: 'letterboxd' and counts as unmatched", async () => {
        const zipBytes = zipSync({
            "watched.csv": strToU8("Date,Name,Year,Letterboxd URI\n2024-02-14,Unmatched Film,2021,https://boxd.it/unm1\n"),
        })

        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: mockResolver }
            )
        })

        const { job } = await importAndWait(token, Buffer.from(zipBytes))
        expect(job.result.imported).toBe(1)
        expect(job.result.unmatched).toBe(1)
        expect(job.result.notes).toContain("1 films couldn't be matched to TMDB and were added by title.")
        expect(job.result.notes).toEqual(
            expect.arrayContaining([expect.stringContaining("Unmatched Film")])
        )

        const unmatchedMedia = await prisma.media.findFirst({
            where: { title: "Unmatched Film", provider: "letterboxd" },
        })
        expect(unmatchedMedia).not.toBeNull()
        expect(unmatchedMedia!.providerId).toBe("boxd.it/unm1")
    })

    it("calls resolver with [] when re-importing a diary-only export", async () => {
        const diaryCsv =
            "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n" +
            "2024-03-01,Diary Only Film,2023,,4.0,No,indie,2024-03-01\n"

        const zipBytes = zipSync({
            "diary.csv": strToU8(diaryCsv),
        })

        const firstResolver = jest.fn(mockResolver)
        const spy = jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: firstResolver }
            )
        })

        const first = await importAndWait(token, Buffer.from(zipBytes))
        expect(first.job.result.imported).toBe(1)
        expect(firstResolver).toHaveBeenCalledWith(
            [{ name: "Diary Only Film", year: 2023 }],
            userId
        )

        // Second import of the identical diary export: should hit catalogue by title+year and make 0 resolver calls
        const secondResolver = jest.fn(mockResolver)
        spy.mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: secondResolver }
            )
        })

        const second = await importAndWait(token, Buffer.from(zipBytes))
        expect(second.job.result.imported).toBe(0)
        expect(second.job.result.skipped).toBe(1)
        expect(secondResolver).toHaveBeenCalledWith([], userId)
    })

    it("returns 400 for non-ZIP or invalid upload", async () => {
        const res = await uploadLetterboxd(token, "plain text not a zip", "bad.zip")
        expect(res.statusCode).toBe(400)
        expect(res.body.message).toContain("This doesn't look like a Letterboxd export")
    })

    it("returns 400 'File is too large (max 10 MB)' for upload over 10 MB", async () => {
        // Create an oversized buffer > 10 MB
        const hugeBuf = Buffer.alloc(10 * 1024 * 1024 + 100, 0)
        const res = await uploadLetterboxd(token, hugeBuf, "huge.zip")
        expect(res.statusCode).toBe(400)
        expect(res.body.message).toBe("File is too large (max 10 MB)")
    })

    it("an import with likes creates the 'Letterboxd likes' collection with those films, and a re-import adds nothing and doesn't duplicate", async () => {
        const zipBytes = zipSync({
            "watched.csv": strToU8("Date,Name,Year,Letterboxd URI\n2025-06-27,Whiplash,2014,https://boxd.it/7bQA\n2025-08-10,Creep,2014,https://boxd.it/7l4c\n"),
            "likes/films.csv": strToU8("Date,Name,Year,Letterboxd URI\n2025-06-27,Whiplash,2014,https://boxd.it/7bQA\n2025-08-10,Creep,2014,https://boxd.it/7l4c\n"),
        })

        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: mockResolver }
            )
        })

        const first = await importAndWait(token, Buffer.from(zipBytes))
        expect(first.job.result.imported).toBe(2)
        expect(first.job.result.liked).toBe(2)
        expect(first.job.result.notes).toContain("Added 2 liked films to the Letterboxd likes collection")

        const coll = await prisma.collection.findFirst({
            where: { userId, nameKey: "letterboxd likes" },
            include: { items: { include: { log: { include: { media: true } } }, orderBy: { position: "asc" } } },
        })
        expect(coll).not.toBeNull()
        expect(coll!.items).toHaveLength(2)
        expect(coll!.items[0].log.media.title).toBe("Whiplash")
        expect(coll!.items[1].log.media.title).toBe("Creep")

        // Re-import
        const second = await importAndWait(token, Buffer.from(zipBytes))
        expect(second.job.result.imported).toBe(0)
        expect(second.job.result.liked).toBe(0)

        const collAfter = await prisma.collection.findFirst({
            where: { userId, nameKey: "letterboxd likes" },
            include: { items: { include: { log: { include: { media: true } } }, orderBy: { position: "asc" } } },
        })
        expect(collAfter!.items).toHaveLength(2)
        expect(collAfter!.items[0].log.media.title).toBe("Whiplash")
        expect(collAfter!.items[1].log.media.title).toBe("Creep")
    })

    it("appends new liked films to an existing 'Letterboxd likes' collection without duplicating", async () => {
        const coll = await prisma.collection.create({
            data: {
                userId,
                name: "Letterboxd likes",
                nameKey: "letterboxd likes",
                ranked: false,
            },
        })

        const existingMedia = await prisma.media.create({
            data: {
                title: "Existing Film",
                mediaTypeId: movieTypeId,
                
            },
        })
        const existingLog = await prisma.userLogs.create({
            data: {
                userId,
                mediaId: existingMedia.id,
                status: "completed",
            },
        })
        await prisma.collectionItem.create({
            data: {
                collectionId: coll.id,
                logId: existingLog.id,
                position: 0,
            },
        })

        const zipBytes = zipSync({
            "likes/films.csv": strToU8("Date,Name,Year,Letterboxd URI\n2025-06-27,Whiplash,2014,https://boxd.it/7bQA\n"),
        })

        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: mockResolver }
            )
        })

        const res = await importAndWait(token, Buffer.from(zipBytes))
        expect(res.job.result.liked).toBe(1)
        expect(res.job.result.notes).toContain("Added 1 liked films to the Letterboxd likes collection")

        const collAfter = await prisma.collection.findFirst({
            where: { userId, id: coll.id },
            include: { items: { include: { log: { include: { media: true } } }, orderBy: { position: "asc" } } },
        })
        expect(collAfter!.items).toHaveLength(2)
        expect(collAfter!.items[0].log.media.title).toBe("Existing Film")
        expect(collAfter!.items[1].log.media.title).toBe("Whiplash")
    })

    it("imports Letterboxd lists as collections, sets wishlist status for list-only films, ignores likes/lists.csv, and prevents duplicates on re-import", async () => {
        const topSciFiCsv = [
            "Letterboxd list export v7",
            "Date,Name,Tags,URL,Description",
            "2024-05-01,Top Sci-Fi,\"sci-fi\",https://boxd.it/list1,Top Sci-Fi movies",
            "",
            "Position,Name,Year,URL",
            "1,Inception,2010,https://boxd.it/1sXg",
            "2,Interstellar,2014,https://boxd.it/157336",
        ].join("\n")

        const cultClassicsCsv = [
            "Date,Name,Tags,URL,Description",
            "2024-05-02,Cult Classics,\"cult\",https://boxd.it/list2,Cult movies",
            "",
            "Position,Name,Year,URL",
            "1,Fight Club,1999,https://boxd.it/550",
        ].join("\n")

        const zipBytes = zipSync({
            "watched.csv": strToU8("Date,Name,Year,Letterboxd URI\n2024-01-10,Inception,2010,https://boxd.it/1sXg\n"),
            "lists/top-sci-fi.csv": strToU8(topSciFiCsv),
            "lists/cult-classics.csv": strToU8(cultClassicsCsv),
            "likes/lists.csv": strToU8("Date,Name,URL\n2024-05-03,Ignored Liked List,https://boxd.it/ignored\n"),
        })

        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: mockResolver }
            )
        })

        // First import
        const first = await importAndWait(token, Buffer.from(zipBytes))
        expect(first.status).toBe(200)
        expect(first.job.result.imported).toBe(3)
        // (f) result has lists and note
        expect(first.job.result.lists).toBe(2)
        expect(first.job.result.notes).toContain("Imported 2 Letterboxd lists into collections (2 films added as Wishlist).")

        // (a) both collections exist with right names, descriptions and order
        const sciFiColl = await prisma.collection.findFirst({
            where: { userId, nameKey: "top sci-fi" },
            include: { items: { include: { log: { include: { media: true } } }, orderBy: { position: "asc" } } },
        })
        expect(sciFiColl).not.toBeNull()
        expect(sciFiColl!.name).toBe("Top Sci-Fi")
        expect(sciFiColl!.description).toBe("Top Sci-Fi movies")
        expect(sciFiColl!.ranked).toBe(false)
        expect(sciFiColl!.items).toHaveLength(2)
        expect(sciFiColl!.items[0].log.media.title).toBe("Inception")
        expect(sciFiColl!.items[1].log.media.title).toBe("Interstellar")

        const cultColl = await prisma.collection.findFirst({
            where: { userId, nameKey: "cult classics" },
            include: { items: { include: { log: { include: { media: true } } }, orderBy: { position: "asc" } } },
        })
        expect(cultColl).not.toBeNull()
        expect(cultColl!.name).toBe("Cult Classics")
        expect(cultColl!.description).toBe("Cult movies")
        expect(cultColl!.ranked).toBe(false)
        expect(cultColl!.items).toHaveLength(1)
        expect(cultColl!.items[0].log.media.title).toBe("Fight Club")

        // (b) film only in list is wishlist, film also in watched stays completed
        const inceptionLog = await prisma.userLogs.findFirst({
            where: { userId, media: { title: "Inception" } },
        })
        expect(inceptionLog).not.toBeNull()
        expect(inceptionLog!.status).toBe("completed")

        const interstellarLog = await prisma.userLogs.findFirst({
            where: { userId, media: { title: "Interstellar" } },
        })
        expect(interstellarLog).not.toBeNull()
        expect(interstellarLog!.status).toBe("wishlist")

        const fightClubLog = await prisma.userLogs.findFirst({
            where: { userId, media: { title: "Fight Club" } },
        })
        expect(fightClubLog).not.toBeNull()
        expect(fightClubLog!.status).toBe("wishlist")

        // (d) likes/lists.csv creates nothing
        const ignoredColl = await prisma.collection.findFirst({
            where: { userId, nameKey: "ignored liked list" },
        })
        expect(ignoredColl).toBeNull()

        // (c) importing the same zip again creates no duplicate collections or items and no extra logs
        const initialLogCount = await prisma.userLogs.count({ where: { userId } })
        const initialCollCount = await prisma.collection.count({ where: { userId } })

        const second = await importAndWait(token, Buffer.from(zipBytes))
        expect(second.status).toBe(200)
        expect(second.job.result.imported).toBe(0)
        expect(second.job.result.lists).toBe(0)

        const logCountAfter = await prisma.userLogs.count({ where: { userId } })
        expect(logCountAfter).toBe(initialLogCount)

        const collCountAfter = await prisma.collection.count({ where: { userId } })
        expect(collCountAfter).toBe(initialCollCount)

        const sciFiCollAfter = await prisma.collection.findFirst({
            where: { userId, nameKey: "top sci-fi" },
            include: { items: true },
        })
        expect(sciFiCollAfter!.items).toHaveLength(2)
    })

    it("(e) a list longer than MAX_ITEMS_PER_COLLECTION is cut with the note", async () => {
        const topSciFiCsv = [
            "Date,Name,Tags,URL,Description",
            "2024-05-01,Top Sci-Fi,,https://boxd.it/list1,Top Sci-Fi movies",
            "",
            "Position,Name,Year,URL",
            "1,Inception,2010,https://boxd.it/1sXg",
            "2,Interstellar,2014,https://boxd.it/157336",
        ].join("\n")

        const zipBytes = zipSync({
            "lists/top-sci-fi.csv": strToU8(topSciFiCsv),
        })

        // Use test seam opts.maxItemsPerCollection: 1
        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: mockResolver, maxItemsPerCollection: 1 }
            )
        })

        const res = await importAndWait(token, Buffer.from(zipBytes))
        expect(res.status).toBe(200)
        expect(res.job.result.notes).toContain("List 'Top Sci-Fi' was cut at 1 films")

        const coll = await prisma.collection.findFirst({
            where: { userId, nameKey: "top sci-fi" },
            include: { items: true },
        })
        expect(coll).not.toBeNull()
        expect(coll!.items).toHaveLength(1)
    })

    it("resolves list films whose TMDB title differs from Letterboxd name without external ID", async () => {
        const animationCsv = [
            "Date,Name,Tags,URL,Description",
            "2024-05-01,Animation Favorites,,https://boxd.it/anim,Great animation",
            "",
            "Position,Name,Year,URL",
            "1,Spirited Away,2001,",
        ].join("\n")

        const zipBytes = zipSync({
            "lists/animation.csv": strToU8(animationCsv),
        })

        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: mockResolver }
            )
        })

        const res = await importAndWait(token, Buffer.from(zipBytes))
        expect(res.status).toBe(200)
        expect(res.job.result.imported).toBe(1)
        expect(res.job.result.lists).toBe(1)

        const coll = await prisma.collection.findFirst({
            where: { userId, nameKey: "animation favorites" },
            include: { items: { include: { log: { include: { media: true } } } } },
        })
        expect(coll).not.toBeNull()
        expect(coll!.items).toHaveLength(1)
        expect(coll!.items[0].log.media.title).toBe("Sen to Chihiro no Kamikakushi")
    })

    it("skips invalid list CSV and reports reason in notes", async () => {
        const emptyListCsv = [
            "Letterboxd list export v7",
            "Date,Name,Tags,URL,Description",
            "2024-05-01,Empty List,,https://boxd.it/empty,Empty list",
            "",
            "Position,Name,Year,URL",
        ].join("\n")

        const zipBytes = zipSync({
            "lists/empty.csv": strToU8(emptyListCsv),
            "watched.csv": strToU8("Date,Name,Year,Letterboxd URI\n2024-01-01,Inception,2010,https://boxd.it/1sXg\n"),
        })

        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: mockResolver }
            )
        })

        const res = await importAndWait(token, Buffer.from(zipBytes))
        expect(res.status).toBe(200)
        expect(res.job.result.notes).toContain("Skipped lists/empty.csv: no films")
    })

    it("aggregates note when list films cannot be resolved to logs", async () => {
        const watchedRows = [
            "Date,Name,Year,Letterboxd URI",
            "2024-01-01,Inception,2010,https://boxd.it/1sXg",
            ...Array.from({ length: 199 }, (_, i) => `2024-01-01,Unmatched Film ${i + 1},2020,https://boxd.it/fill-${i + 1}`),
        ].join("\n")

        const topSciFiCsv = [
            "Date,Name,Tags,URL,Description",
            "2024-05-01,Top Sci-Fi,,https://boxd.it/list1,Top Sci-Fi movies",
            "",
            "Position,Name,Year,URL",
            "1,Inception,2010,https://boxd.it/1sXg",
            "2,Interstellar,2014,https://boxd.it/157336",
        ].join("\n")

        const zipBytes = zipSync({
            "watched.csv": strToU8(watchedRows),
            "lists/top-sci-fi.csv": strToU8(topSciFiCsv),
        })

        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService,
                u,
                files,
                { ...opts, resolver: mockResolver }
            )
        })

        const realTx = appPrisma.$transaction.bind(appPrisma)
        let txCall = 0
        const spyTx = jest.spyOn(appPrisma, "$transaction").mockImplementation((async (...args: unknown[]) => {
            txCall++
            if (txCall === 2) {
                throw new Error("Simulated chunk 2 failure")
            }
            return (realTx as (...a: unknown[]) => Promise<unknown>)(...args)
        }) as unknown as typeof realTx)

        try {
            const res = await importAndWait(token, Buffer.from(zipBytes))
            expect(res.status).toBe(200)
            expect(res.job.result.notes).toContain("1 films from list 'Top Sci-Fi' couldn't be added")

            const coll = await prisma.collection.findFirst({
                where: { userId, nameKey: "top sci-fi" },
                include: { items: { include: { log: { include: { media: true } } } } },
            })
            expect(coll).not.toBeNull()
            expect(coll!.items).toHaveLength(1)
            expect(coll!.items[0].log.media.title).toBe("Inception")
        } finally {
            spyTx.mockRestore()
        }
    })

    it("one log per film with an entry per diary row; a re-import changes nothing; an old import upgrades", async () => {
        const diaryHeader = "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date"
        const reviewHeader = "Date,Name,Year,Letterboxd URI,Rating,Rewatch,Review,Tags,Watched Date"
        const uri = "https://boxd.it/fc1"
        const zipBytes = zipSync({
            "ratings.csv": strToU8(`Date,Name,Year,Letterboxd URI,Rating\n2024-01-11,Fight Club,1999,${uri},4.5\n`),
            "diary.csv": strToU8([
                diaryHeader,
                `2024-01-11,Fight Club,1999,${uri},4,No,,2024-01-10`,
                `2023-06-02,Fight Club,1999,${uri},4,Yes,,2023-06-01`,
                `2022-03-05,Fight Club,1999,${uri},3,Yes,,2022-03-04`,
            ].join("\n") + "\n"),
            "reviews.csv": strToU8([
                reviewHeader,
                `2024-01-11,Fight Club,1999,${uri},4,No,Newest review,,2024-01-10`,
                `2023-06-02,Fight Club,1999,${uri},4,Yes,Older review,,2023-06-01`,
            ].join("\n") + "\n"),
        })
        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService, u, files, { ...opts, resolver: mockResolver }
            )
        })
        const day = (d: Date | null) => d?.toISOString().slice(0, 10)
        const loadLog = async () => {
            const media = await prisma.media.findFirstOrThrow({ where: { provider: "tmdb", providerId: "movie-550" } })
            return prisma.userLogs.findUniqueOrThrow({
                where: { userId_mediaId: { userId, mediaId: media.id } },
                include: { entries: { orderBy: { finishedAt: "desc" } } },
            })
        }

        // first import: one log, three entries, the review on its own date, the rating from ratings.csv
        const first = await importAndWait(token, Buffer.from(zipBytes))
        expect(first.job.result).toMatchObject({ imported: 1, updated: 0, skipped: 0, entriesAdded: 3 })
        const log = await loadLog()
        expect(log.rating).toBe(90)
        expect(log.notes).toBe("Newest review")
        expect(log.entries.map(e => day(e.finishedAt))).toEqual(["2024-01-10", "2023-06-01", "2022-03-04"])
        // the newest review is the log's notes, so only the older one is an entry note
        expect(log.entries.map(e => e.note)).toEqual([null, "Older review", null])

        // re-import: nothing changes
        const again = await importAndWait(token, Buffer.from(zipBytes))
        expect(again.job.result).toMatchObject({ imported: 0, updated: 0, skipped: 1, entriesAdded: 0 })
        expect(await prisma.logEntry.count({ where: { logId: log.id } })).toBe(3)

        // upgrade path: an earlier import left one entry at the latest diary date (what the migration makes)
        await prisma.logEntry.deleteMany({ where: { logId: log.id } })
        await prisma.logEntry.create({ data: { logId: log.id, startedAt: new Date("2024-01-10"), finishedAt: new Date("2024-01-10") } })
        const upgraded = await importAndWait(token, Buffer.from(zipBytes))
        expect(upgraded.job.result).toMatchObject({ imported: 0, updated: 1, skipped: 0, entriesAdded: 2 })
        const afterUpgrade = await loadLog()
        expect(afterUpgrade.entries.map(e => day(e.finishedAt))).toEqual(["2024-01-10", "2023-06-01", "2022-03-04"])
        expect(afterUpgrade.entries[0].id).toBe((await prisma.logEntry.findFirstOrThrow({ where: { logId: log.id }, orderBy: { created_at: "asc" } })).id)

        // and a second re-import after the upgrade changes nothing
        const settled = await importAndWait(token, Buffer.from(zipBytes))
        expect(settled.job.result).toMatchObject({ imported: 0, updated: 0, skipped: 1, entriesAdded: 0 })
    })

    it("reports ambiguous TMDB matches in the import summary", async () => {
        const zipBytes = zipSync({
            "watched.csv": strToU8("Date,Name,Year,Letterboxd URI\n2024-02-14,Ambiguous Film,2024,https://boxd.it/amb\n"),
        })

        const ambiguousResolver: LetterboxdResolver = async (films) => {
            const map = new Map<string, LetterboxdResolvedMatch | null>()
            for (const f of films) {
                map.set(letterboxdFilmKey(f.name, f.year), {
                    mediaType: "movie",
                    title: "Ambiguous Film",
                    creator: null,
                    year: "2024",
                    description: null,
                    source: "tmdb",
                    sourceId: "movie-ambiguous",
                    imageUrl: null,
                    details: null,
                    ambiguous: true,
                })
            }
            return map
        }

        jest.spyOn(letterboxdImportService, "importFromLetterboxd").mockImplementation(async (u, files, opts) => {
            return LetterboxdImportService.prototype.importFromLetterboxd.call(
                letterboxdImportService, u, files, { ...opts, resolver: ambiguousResolver }
            )
        })

        const { job } = await importAndWait(token, Buffer.from(zipBytes))
        expect(job.result.ambiguous).toBe(1)
        expect(job.result.notes).toEqual(expect.arrayContaining([
            expect.stringContaining("1 film had multiple TMDB matches"),
            expect.stringContaining("Ambiguous Film (2024)"),
        ]))
        expect(job.result.notes.join(" ")).toContain('"Change match…"')
    })
})
