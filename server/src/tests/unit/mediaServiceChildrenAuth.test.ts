import { jest } from '@jest/globals'
import prisma from '@/prismaClient.js'
import { MediaService } from '@/services/mediaService.js'

describe('MediaService.getChildren authorization', () => {
    const service = new MediaService()
    const userId = '018f0000-0000-7000-8000-000000000001'
    const parentId = '018f0000-0000-7000-8000-000000000010'

    beforeEach(() => {
        jest.restoreAllMocks()
    })

    it('throws 404 when parent media does not exist or is owned by another user', async () => {
        const findFirstSpy = jest.spyOn(prisma.media, 'findFirst').mockResolvedValue(null)
        const findManySpy = jest.spyOn(prisma.media, 'findMany')

        await expect(service.getChildren(parentId, userId)).rejects.toMatchObject({
            status: 404,
            message: 'Media not found',
        })

        expect(findFirstSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                where: {
                    id: parentId,
                    OR: [{ user: { username: 'system' } }, { userId }],
                },
            })
        )
        expect(findManySpy).not.toHaveBeenCalled()
    })

    it('returns children when parent media is visible to the user (owned or system)', async () => {
        const findFirstSpy = jest.spyOn(prisma.media, 'findFirst').mockResolvedValue({
            id: parentId,
            userId,
            title: 'Parent Album',
            mediaType: { id: 'mt-1', name: 'music' },
            genres: [],
            creators: [],
            externalIds: [],
            logs: [],
        } as never)
        const findManySpy = jest.spyOn(prisma.media, 'findMany').mockResolvedValue([] as never)

        const result = await service.getChildren(parentId, userId)

        expect(findFirstSpy).toHaveBeenCalledTimes(1)
        expect(findManySpy).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { parentId },
            })
        )
        expect(result).toEqual([])
    })
})
