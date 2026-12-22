import { createImportedMedia, withCatalogEnrichment } from "@/api/domain/media.js"
import { enqueueChildCompletionIfEligible } from "@/services/childCompletionService.js"
import { handlePrismaError } from "@/middleWare/errorHandlerMiddleware.js"
import prisma from "@/prismaClient.js"
import {
    findMediaById,
    findMediaForUserById,
    createMediaRecord,
    updateMediaForUser,
    deleteMedia,
    getAllMediasUserCreated,
    findMediaChildren,
} from "@/repositories/mediaRepository.js"

import { findMediaTypeForUserOrGlobal } from "@/repositories/mediaTypeRepository.js"

import {
    CreateMediaDto,
    UpdateMediaDto,
    DeleteMediaDto,
} from "@/schemas/mediaSchemas.js"
import { CreateMediaAndLogDto } from "@/schemas/search/searchSchemas.js"
import { AppError } from "@/api/domain/error.js"
import { DbClient } from "@/db.js"

/**
 * For creator, year, description and imageUrl: undefined keeps the stored value, null clears it.
 * The controller computes this distinction from the raw request body before calling the service.
 */
export type UpdateMediaServiceInput = Omit<UpdateMediaDto, "creator" | "year" | "description" | "imageUrl"> & {
    creator: string | null | undefined
    year: number | null | undefined
    description: string | null | undefined
    imageUrl: string | null | undefined
}

/**
 * For an existing log, only fields explicitly present in the request body may change (undefined preserves them).
 */
export type CreateMediaAndLogServiceInput = Omit<CreateMediaAndLogDto, "logData"> & {
    logData: {
        status: string | null | undefined
        rating: number | null | undefined
        notes: string | null | undefined
        tags: CreateMediaAndLogDto["logData"]["tags"]
    }
}

export class MediaService {
    async getAll(userId: string) {
        return getAllMediasUserCreated(userId)
    }

    async getChildren(mediaId: string, userId: string) {
        const parent = await findMediaForUserById(mediaId, userId, prisma)
        if (!parent) {
            throw new AppError("Media not found", 404)
        }
        return findMediaChildren(mediaId, userId, prisma)
    }

    // Create new media for an userId
    async create(userId: string, input: CreateMediaDto) {
        const {
            title,
            mediaType,
            creator,
            year,
            description,
            details,
            imageUrl,
            subtype,
            releaseDate,
        } = input

        const type = await findMediaTypeForUserOrGlobal(mediaType.name, userId, prisma)
        if (!type) {
            throw new AppError("Media Type does not exist", 404)
        }

        try {
            return await createMediaRecord(
                {
                    title,
                    type,
                    creator,
                    year,
                    provider: null,
                    providerId: null,
                    description,
                    details,
                    imageUrl,
                    userId,
                    subtype,
                    releaseDate,
                },
                prisma
            )
        } catch (error: unknown) {
            handlePrismaError(error, {
                uniqueMessage: "Media already exists"
            })
        }
    }

    // Update media for userId using mediaId
    async update(userId: string, mediaId: string, input: UpdateMediaServiceInput) {
        const {
            title,
            mediaType,
            creator,
            year,
            description,
            details,
            imageUrl,
            subtype,
            releaseDate,
        } = input

        try {
            return await prisma.$transaction(async (tx: DbClient) => {
                const existing = await findMediaById(mediaId, tx)
                if (!existing) {
                    throw new AppError("Media not found", 404)
                }

                if (existing.userId !== userId) {
                    throw new AppError("You can only edit medias that you created", 403)
                }

                const type = await findMediaTypeForUserOrGlobal(mediaType.name, userId, tx)
                if (!type) {
                    throw new AppError("Media Type does not exist", 404)
                }

                return await updateMediaForUser(
                    title,
                    type,
                    creator,
                    year,
                    null,
                    null,
                    description,
                    details,
                    imageUrl,
                    userId,
                    mediaId,
                    subtype,
                    releaseDate,
                    null,
                    tx
                )
            })
        } catch (error: unknown) {
            handlePrismaError(error, {
                uniqueMessage: "Media already exists, please enter new information",
                notFoundMessage: "Media not found"
            })
        }
    }

    async delete(userId: string, mediaId: string, input: DeleteMediaDto) {
        const { confirm } = input

        try {
            return await prisma.$transaction(async (tx: DbClient) => {
                const media = await findMediaById(mediaId, tx)
                if (!media) {
                    throw new AppError("Media not found", 404)
                }

                if (media.userId !== userId) {
                    throw new AppError("You can only delete medias that you created", 403)
                }

                if (!confirm) {
                    return {
                        message: `Deleting ${media.title} will also delete your Log of it. Confirm deletion?`,
                        logsCount: media.logs.length,
                    }
                }

                await deleteMedia(mediaId, tx)
                return { message: "Media deleted" }
            })
        } catch (error: unknown) {
            handlePrismaError(error, {
                notFoundMessage: "Media not found"
            })
        }
    }

    async createMediaAndLog(userId: string, input: CreateMediaAndLogServiceInput) {
        const { mediaData, logData, entry, parent } = input
        try {
            const result = await withCatalogEnrichment(
                userId,
                mediaData,
                parent ?? null,
                (parentMediaId) =>
                    prisma.$transaction(async (tx: DbClient) =>
                        createImportedMedia(
                            {
                                userId,
                                mediaTypeName: mediaData.mediaType,
                                mediaData,
                                logData,
                                entry,
                                parent: parent ?? null,
                                parentMediaId,
                            },
                            tx
                        )
                    )
            )
            if (result.media) await enqueueChildCompletionIfEligible(userId, result.media, logData.status, entry ?? undefined)
            return result
        } catch (error: unknown) {
            handlePrismaError(error, {
                notFoundMessage: "Media or log not found",
                uniqueMessage: "Media or log already exists"
            })
        }
    }
}

export const mediaService = new MediaService()
