import { jest } from '@jest/globals'
import type { Request, Response, NextFunction } from 'express'
import prisma from '@/prismaClient.js'
import { AppError } from '@/api/domain/error.js'
import { MediaRefreshService } from '@/services/mediaRefreshService.js'
import { bulkRefreshMedia } from '@/api/controllers/mediaController.js'
import { listJobs } from '@/api/controllers/jobController.js'
import { bulkRefreshMediaSchema } from '@/schemas/mediaSchemas.js'
import { getQueue } from '@/queue/index.js'

const USER_ID = '018f0000-0000-7000-8000-000000000001'

function makeRes() {
    const res = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis(),
    } as unknown as Response
    return res
}

function makeReq(overrides: Partial<Request> = {}): Request {
    return {
        userId: USER_ID,
        body: {},
        query: {},
        params: {},
        ...overrides,
    } as unknown as Request
}

describe('bulkRefreshMediaSchema', () => {
    it('normalizes empty/null mediaType to undefined and defaults force to false', () => {
        expect(bulkRefreshMediaSchema.parse({})).toEqual({ mediaType: undefined, force: false })
        expect(bulkRefreshMediaSchema.parse({ mediaType: '' })).toEqual({ mediaType: undefined, force: false })
        expect(bulkRefreshMediaSchema.parse({ mediaType: null, force: true })).toEqual({ mediaType: undefined, force: true })
        expect(bulkRefreshMediaSchema.parse({ mediaType: 'Movie' })).toEqual({ mediaType: 'movie', force: false })
    })

    it('rejects unknown media types', () => {
        expect(() => bulkRefreshMediaSchema.parse({ mediaType: 'podcast' })).toThrow()
    })
})

describe('MediaRefreshService.bulkRefreshMedia', () => {
    const service = new MediaRefreshService()

    beforeEach(() => {
        jest.restoreAllMocks()
    })

    it('returns empty summary and reports 100% progress when no items match', async () => {
        jest.spyOn(prisma.media, 'findMany').mockResolvedValue([] as never)
        const progress: number[] = []

        const result = await service.bulkRefreshMedia(USER_ID, { force: false }, (pct) => {
            progress.push(pct)
        })

        expect(result).toEqual({
            total: 0,
            refreshed: 0,
            skipped: 0,
            failed: 0,
            errors: [],
            errorsTruncated: 0,
        })
        expect(progress).toEqual([100])
    })

    it('refreshes matching provider-backed items, reports monotonic progress to 100', async () => {
        jest.spyOn(prisma.media, 'findMany').mockResolvedValue([
            { id: 'm1', title: 'Book 1', provider: 'openlibrary', syncedAt: null },
            { id: 'm2', title: 'Anime 1', provider: 'anilist', syncedAt: new Date(Date.now() - 60 * 60 * 1000) },
        ] as never)
        jest.spyOn(prisma.userAPIKey, 'findMany').mockResolvedValue([] as never)
        const refreshSpy = jest.spyOn(service, 'refreshMedia').mockResolvedValue({} as never)

        const progress: number[] = []
        const result = await service.bulkRefreshMedia(USER_ID, { mediaType: 'book', force: false }, (pct) => {
            progress.push(pct)
        })

        expect(refreshSpy).toHaveBeenCalledTimes(2)
        expect(refreshSpy).toHaveBeenCalledWith(USER_ID, 'm1', { bypassCooldown: false })
        expect(refreshSpy).toHaveBeenCalledWith(USER_ID, 'm2', { bypassCooldown: false })
        expect(progress).toEqual([50, 100])
        expect(result).toEqual({
            total: 2,
            refreshed: 2,
            skipped: 0,
            failed: 0,
            errors: [],
            errorsTruncated: 0,
        })
    })

    it('respects 10-minute cooldown when force=false and bypasses when force=true', async () => {
        const recent = new Date(Date.now() - 2 * 60 * 1000)
        jest.spyOn(prisma.media, 'findMany').mockResolvedValue([
            { id: 'm1', title: 'Recent Book', provider: 'openlibrary', syncedAt: recent },
        ] as never)
        jest.spyOn(prisma.userAPIKey, 'findMany').mockResolvedValue([] as never)
        const refreshSpy = jest.spyOn(service, 'refreshMedia').mockResolvedValue({} as never)

        const skippedResult = await service.bulkRefreshMedia(USER_ID, { force: false })
        expect(refreshSpy).not.toHaveBeenCalled()
        expect(skippedResult).toMatchObject({ total: 1, refreshed: 0, skipped: 1, failed: 0 })

        const forcedResult = await service.bulkRefreshMedia(USER_ID, { force: true })
        expect(refreshSpy).toHaveBeenCalledWith(USER_ID, 'm1', { bypassCooldown: true })
        expect(forcedResult).toMatchObject({ total: 1, refreshed: 1, skipped: 0, failed: 0 })
    })

    it('skips items whose required API key is missing, including Steam without RAWG key', async () => {
        jest.spyOn(prisma.media, 'findMany').mockResolvedValue([
            { id: 'm1', title: 'Movie 1', provider: 'tmdb', syncedAt: null },
            { id: 'm2', title: 'Steam Game', provider: 'steam', syncedAt: null },
            { id: 'm3', title: 'Board Game', provider: 'bgg', syncedAt: null },
        ] as never)
        jest.spyOn(prisma.userAPIKey, 'findMany').mockResolvedValue([
            { service: 'bgg', key: 'bgg-key' },
        ] as never)
        const refreshSpy = jest.spyOn(service, 'refreshMedia').mockResolvedValue({} as never)

        const result = await service.bulkRefreshMedia(USER_ID, { force: false })

        expect(refreshSpy).toHaveBeenCalledTimes(1)
        expect(refreshSpy).toHaveBeenCalledWith(USER_ID, 'm3', { bypassCooldown: false })
        expect(result).toMatchObject({ total: 3, refreshed: 1, skipped: 2, failed: 0 })
    })

    it('isolates per-item errors, treats 429/Nothing to refresh/Media not found as skipped, and caps errors at 20', async () => {
        const items = Array.from({ length: 24 }, (_, idx) => ({
            id: `m-${idx}`,
            title: `Book ${idx}`,
            provider: 'openlibrary',
            syncedAt: null,
        }))
        jest.spyOn(prisma.media, 'findMany').mockResolvedValue(items as never)
        jest.spyOn(prisma.userAPIKey, 'findMany').mockResolvedValue([] as never)

        jest.spyOn(service, 'refreshMedia').mockImplementation(async (_u, id) => {
            if (id === 'm-0') throw new AppError('Recent', 429)
            if (id === 'm-1') throw new AppError('Nothing to refresh', 400)
            if (id === 'm-2') throw new AppError('Media not found', 404)
            throw new AppError(`Upstream 503 for ${id}`, 503)
        })

        const result = await service.bulkRefreshMedia(USER_ID, { force: false })

        expect(result.total).toBe(24)
        expect(result.refreshed).toBe(0)
        expect(result.skipped).toBe(3)
        expect(result.failed).toBe(21)
        expect(result.errors).toHaveLength(20)
        expect(result.errorsTruncated).toBe(1)
        expect(result.errors[0]).toEqual({
            mediaId: 'm-3',
            title: 'Book 3',
            reason: 'Upstream 503 for m-3',
        })
    })
})

describe('bulkRefreshMedia controller', () => {
    beforeEach(() => {
        jest.restoreAllMocks()
    })

    it('enqueues media.bulkRefresh and returns 202 with jobId', async () => {
        const queue = getQueue()
        jest.spyOn(queue, 'listJobs').mockResolvedValue([])
        const enqueueSpy = jest.spyOn(queue, 'enqueue').mockResolvedValue({ id: 'job-123' })

        const req = makeReq({ body: { mediaType: 'movie', force: true } })
        const res = makeRes()
        const next = jest.fn() as NextFunction

        await bulkRefreshMedia(req, res, next)

        expect(next).not.toHaveBeenCalled()
        expect(enqueueSpy).toHaveBeenCalledWith(
            'media.bulkRefresh',
            { mediaType: 'movie', force: true },
            { userId: USER_ID, attempts: 1 }
        )
        expect(res.status).toHaveBeenCalledWith(202)
        expect(res.json).toHaveBeenCalledWith({ jobId: 'job-123' })
    })

    it('returns 409 with existing jobId when a bulk refresh is already running', async () => {
        const queue = getQueue()
        jest.spyOn(queue, 'listJobs').mockResolvedValue([
            {
                id: 'running-job-1',
                name: 'media.bulkRefresh',
                status: 'active',
                progress: 40,
                result: null,
                error: null,
                userId: USER_ID,
                createdAt: new Date().toISOString(),
                finishedAt: null,
            },
        ])
        const enqueueSpy = jest.spyOn(queue, 'enqueue')

        const req = makeReq({ body: {} })
        const res = makeRes()
        const next = jest.fn() as NextFunction

        await bulkRefreshMedia(req, res, next)

        expect(next).not.toHaveBeenCalled()
        expect(enqueueSpy).not.toHaveBeenCalled()
        expect(res.status).toHaveBeenCalledWith(409)
        expect(res.json).toHaveBeenCalledWith({
            message: 'A bulk refresh is already running',
            jobId: 'running-job-1',
        })
    })
})

describe('jobController.listJobs', () => {
    beforeEach(() => {
        jest.restoreAllMocks()
    })

    it('accepts name=media.bulkRefresh without returning 400', async () => {
        const queue = getQueue()
        const listSpy = jest.spyOn(queue, 'listJobs').mockResolvedValue([])

        const req = makeReq({ query: { name: 'media.bulkRefresh', limit: '1' } })
        const res = makeRes()
        const next = jest.fn() as NextFunction

        await listJobs(req, res, next)

        expect(next).not.toHaveBeenCalled()
        expect(listSpy).toHaveBeenCalledWith({ userId: USER_ID, name: 'media.bulkRefresh', limit: 1 })
        expect(res.status).toHaveBeenCalledWith(200)
        expect(res.json).toHaveBeenCalledWith([])
    })
})
