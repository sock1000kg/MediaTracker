import { describe, it, expect, jest } from "@jest/globals"
import { applySearchResultToMedia, StoredMedia } from "@/services/applySearchResult.js"
import { SearchResult } from "@/schemas/search/searchSchemas.js"
import { DbClient } from "@/db.js"

function makeFakeDb() {
    const deleteMany = jest.fn(async (_args?: unknown) => ({ count: 1 }))
    const altTitleDeleteMany = jest.fn(async (_args?: unknown) => ({ count: 1 }))
    const altTitleCreateMany = jest.fn(async (_args?: unknown) => ({ count: 0 }))
    const altTitleCount = jest.fn(async (_args?: unknown) => 0)
    const update = jest.fn(async (_args?: unknown) => ({}))
    const db = {
        media: { update },
        mediaGenre: { deleteMany },
        mediaAltTitle: {
            deleteMany: altTitleDeleteMany,
            createMany: altTitleCreateMany,
            count: altTitleCount,
        },
    } as unknown as DbClient
    return { db, update, deleteMany, altTitleDeleteMany, altTitleCreateMany, altTitleCount }
}

const storedMedia: StoredMedia = {
    id: "media-1",
    title: "Test Album",
    year: 2020,
    releaseDate: null,
    description: "Desc",
    imageUrl: null,
    creator: "Artist",
    details: {},
}

const emptyGenresResult: SearchResult = {
    mediaType: "music",
    subtype: "album",
    source: "musicbrainz",
    sourceId: "rg-1",
    title: "Test Album",
    originalTitle: null,
    creator: "Artist",
    year: "2020",
    description: "Desc",
    imageUrl: null,
    genres: [],
    details: {},
}

describe("applySearchResultToMedia", () => {
    it("clears genres when replaceGenres is true and result.genres is empty", async () => {
        const { db, deleteMany } = makeFakeDb()

        await applySearchResultToMedia(storedMedia, emptyGenresResult, {
            mediaTypeName: "music",
            subtype: "album",
            replaceGenres: true,
            db,
        })

        expect(deleteMany).toHaveBeenCalledTimes(1)
        expect(deleteMany).toHaveBeenCalledWith({ where: { mediaId: "media-1" } })
    })

    it("leaves genres intact when replaceGenres is omitted or false and result.genres is empty", async () => {
        const { db, deleteMany } = makeFakeDb()

        await applySearchResultToMedia(storedMedia, emptyGenresResult, {
            mediaTypeName: "music",
            subtype: "album",
            db,
        })
        await applySearchResultToMedia(storedMedia, emptyGenresResult, {
            mediaTypeName: "music",
            subtype: "album",
            replaceGenres: false,
            db,
        })

        expect(deleteMany).not.toHaveBeenCalled()
    })
})
