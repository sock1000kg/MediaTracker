import prisma from "@/prismaClient.js"
import { MediaType, DbClient } from "@/db.js"

//MEDIA TYPE
export async function getAllMediaTypesForUser(userId: string): Promise<MediaType[]> {
    return prisma.mediaType.findMany({
        where: { 
            OR: [
                {  user: { username: 'system' } }, 
                { userId }
            ] 
        }
    })
}

// Each user has uniquely tied mediaType names (except the global ones)
export async function findMediaTypeForUserOrGlobal(typeName: string, userId: string, client: DbClient): Promise<MediaType | null>  {
    return client.mediaType.findFirst({
        where: {
            name: typeName,
            OR: [
                {  user: { username: 'system' } }, 
                { userId: userId}
            ]
        }
    })
}

/** One of the user's own types, with how many media a delete would take with it. */
export async function findMediaTypeForUser(name: string, userId: string): Promise<(MediaType & { _count: { media: number } }) | null> {
    return prisma.mediaType.findFirst({ 
        where: { 
            name, 
            userId 
        }, 
        include: { _count: { select: { media: true } } } 
    })
}

export async function createMediaTypeForUser(name: string, userId: string, client: DbClient): Promise<MediaType> {
    return client.mediaType.create({ 
        data: { 
            name, 
            userId 
        }
    })
}

// User can only delete media types that is tied to their ID (aka their own created types)
export async function deleteMediaTypeForUser(name: string, userId: string, client: DbClient): Promise<void> {
    await client.mediaType.delete({ 
        where: { 
            userId_name: { 
                userId, 
                name 
            } 
        } 
    })
}

export async function deleteAllMediaTypeForUser(userId: string, client: DbClient): Promise<void> {
    await client.mediaType.deleteMany({ 
        where: { 
            userId
        } 
    })
}

export async function updateMediaTypeForUser(oldName: string, newName: string, userId: string): Promise<MediaType> {
  return prisma.mediaType.update({
    where: { 
        userId_name: { 
            userId, 
            name: oldName 
        } 
    },
    data: { 
        name: 
        newName 
    },
  })
}
