import { describe, expect, it, jest, beforeEach } from "@jest/globals"
import type { DbClient } from "@/db.js"
import { transferImportExternalIds } from "@/services/mediaMergeService.js"
import { reassignLogMediaSchema } from "@/schemas/logSchemas.js"

const UUID_1 = "11111111-1111-4111-8111-111111111111"
const UUID_2 = "22222222-2222-4222-8222-222222222222"
const SYSTEM_ID = "00000000-0000-4000-8000-000000000001"
const USER_ID = "33333333-3333-4333-8333-333333333333"
const OTHER_USER_ID = "44444444-4444-4444-8444-444444444444"

function makeTxMock() {
    return {
        user: {
            findUnique: jest.fn<(...args: unknown[]) => Promise<{ id: string } | null>>().mockResolvedValue({ id: SYSTEM_ID }),
        },
        mediaExternalId: {
            updateMany: jest.fn<(...args: unknown[]) => Promise<{ count: number }>>().mockResolvedValue({ count: 0 }),
            createMany: jest.fn<(...args: unknown[]) => Promise<{ count: number }>>().mockResolvedValue({ count: 1 }),
        },
        userLogs: {
            count: jest.fn<(...args: unknown[]) => Promise<number>>().mockResolvedValue(0),
            findUnique: jest.fn<(...args: unknown[]) => Promise<{ id: string } | null>>().mockResolvedValue(null),
            update: jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue({}),
        },
        media: {
            delete: jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue({}),
            findUnique: jest.fn<(...args: unknown[]) => Promise<unknown>>().mockResolvedValue(null),
        },
    }
}

describe("transferImportExternalIds", () => {
    it("moves steam external IDs and deletes a bare steam orphan when no logs remain", async () => {
        const tx = makeTxMock()

        await transferImportExternalIds(
            { id: UUID_1, userId: SYSTEM_ID, provider: "steam", providerId: "3527290" },
            UUID_2,
            tx as unknown as DbClient
        )

        expect(tx.mediaExternalId.updateMany).toHaveBeenCalledWith({
            where: { mediaId: UUID_1, provider: { in: ["letterboxd", "steam"] } },
            data: { mediaId: UUID_2 },
        })
        expect(tx.mediaExternalId.createMany).toHaveBeenCalledWith({
            data: [{ mediaId: UUID_2, provider: "steam", externalId: "3527290" }],
            skipDuplicates: true,
        })
        expect(tx.userLogs.count).toHaveBeenCalledWith({ where: { mediaId: UUID_1 } })
        expect(tx.media.delete).toHaveBeenCalledWith({ where: { id: UUID_1 } })
    })

    it("keeps a bare steam row when other logs still reference it", async () => {
        const tx = makeTxMock()
        tx.userLogs.count.mockResolvedValue(2)

        await transferImportExternalIds(
            { id: UUID_1, userId: SYSTEM_ID, provider: "steam", providerId: "3527290" },
            UUID_2,
            tx as unknown as DbClient
        )

        expect(tx.mediaExternalId.createMany).toHaveBeenCalledWith({
            data: [{ mediaId: UUID_2, provider: "steam", externalId: "3527290" }],
            skipDuplicates: true,
        })
        expect(tx.media.delete).not.toHaveBeenCalled()
    })
})

describe("reassignLogMediaSchema", () => {
    it("accepts both { mediaData } and { mediaId }", () => {
        const byId = reassignLogMediaSchema.safeParse({ mediaId: UUID_1 })
        expect(byId.success).toBe(true)

        const byData = reassignLogMediaSchema.safeParse({
            mediaData: {
                title: "PEAK",
                mediaType: "game",
                source: "rawg",
                sourceId: "peak-3",
                year: 2025,
                creator: null,
                description: null,
                imageUrl: null,
            },
        })
        expect(byData.success).toBe(true)
    })

    it("rejects empty body and invalid mediaId", () => {
        expect(reassignLogMediaSchema.safeParse({}).success).toBe(false)
        expect(reassignLogMediaSchema.safeParse({ mediaId: "not-a-uuid" }).success).toBe(false)
    })
})

describe("logService.reassignMedia with { mediaId }", () => {
    const prismaMock = {
        userLogs: {
            findUnique: jest.fn<() => Promise<unknown>>(),
        },
        $transaction: jest.fn<(fn: (tx: DbClient) => Promise<unknown>) => Promise<unknown>>(),
    }

    const findLogByIdMock = jest.fn<() => Promise<unknown>>()

    let logService: typeof import("@/services/logService.js").logService

    beforeEach(async () => {
        jest.resetModules()
        jest.clearAllMocks()

        jest.unstable_mockModule("@/prismaClient.js", () => ({
            default: prismaMock,
        }))
        jest.unstable_mockModule("@/repositories/logsRepository.js", () => ({
            LOG_INCLUDE: {},
            getAllLogs: jest.fn(),
            createLog: jest.fn(),
            findLogById: findLogByIdMock,
            findLogOfUserByMediaId: jest.fn(),
            updateLog: jest.fn(),
            deleteLog: jest.fn(),
            deleteAllLogsForUser: jest.fn(),
            mapLogWithTags: jest.fn(),
            attachChildSummaries: jest.fn(),
        }))

        const mod = await import("@/services/logService.js")
        logService = mod.logService
    })

    it("moves a provider-media log to user-owned custom media of the same type without transferring external IDs", async () => {
        const tx = makeTxMock()
        tx.media.findUnique.mockResolvedValue({
            id: UUID_2,
            userId: USER_ID,
            provider: null,
            mediaType: { name: "game" },
        })
        prismaMock.userLogs.findUnique.mockResolvedValue({
            id: "log-1",
            userId: USER_ID,
            mediaId: UUID_1,
            media: { id: UUID_1, userId: SYSTEM_ID, provider: "steam", providerId: "3527290", mediaType: { name: "game" } },
        })
        prismaMock.$transaction.mockImplementation(async (fn) => fn(tx as unknown as DbClient))
        findLogByIdMock.mockResolvedValue({ id: "log-1", mediaId: UUID_2 })

        const res = await logService.reassignMedia(USER_ID, "log-1", { mediaId: UUID_2 })

        expect(res).toEqual({ id: "log-1", mediaId: UUID_2 })
        expect(tx.userLogs.update).toHaveBeenCalledWith({
            where: { id: "log-1" },
            data: { mediaId: UUID_2 },
        })
        expect(tx.mediaExternalId.updateMany).not.toHaveBeenCalled()
        expect(tx.mediaExternalId.createMany).not.toHaveBeenCalled()
        expect(tx.media.delete).not.toHaveBeenCalled()
    })

    it("rejects non-owned, non-custom, and wrong-type targets", async () => {
        prismaMock.userLogs.findUnique.mockResolvedValue({
            id: "log-1",
            userId: USER_ID,
            mediaId: UUID_1,
            media: { id: UUID_1, userId: SYSTEM_ID, provider: "steam", providerId: "3527290", mediaType: { name: "game" } },
        })

        // Non-owned
        const txOther = makeTxMock()
        txOther.media.findUnique.mockResolvedValue({
            id: UUID_2,
            userId: OTHER_USER_ID,
            provider: null,
            mediaType: { name: "game" },
        })
        prismaMock.$transaction.mockImplementationOnce(async (fn) => fn(txOther as unknown as DbClient))
        await expect(logService.reassignMedia(USER_ID, "log-1", { mediaId: UUID_2 })).rejects.toMatchObject({
            status: 404,
            message: "Custom media not found",
        })

        // Non-custom (has provider)
        const txProvider = makeTxMock()
        txProvider.media.findUnique.mockResolvedValue({
            id: UUID_2,
            userId: USER_ID,
            provider: "rawg",
            mediaType: { name: "game" },
        })
        prismaMock.$transaction.mockImplementationOnce(async (fn) => fn(txProvider as unknown as DbClient))
        await expect(logService.reassignMedia(USER_ID, "log-1", { mediaId: UUID_2 })).rejects.toMatchObject({
            status: 404,
            message: "Custom media not found",
        })

        // Wrong media type
        const txWrongType = makeTxMock()
        txWrongType.media.findUnique.mockResolvedValue({
            id: UUID_2,
            userId: USER_ID,
            provider: null,
            mediaType: { name: "movie" },
        })
        prismaMock.$transaction.mockImplementationOnce(async (fn) => fn(txWrongType as unknown as DbClient))
        await expect(logService.reassignMedia(USER_ID, "log-1", { mediaId: UUID_2 })).rejects.toMatchObject({
            status: 400,
            message: "Replacement item must be the same media type",
        })
    })
})
