import { describe, expect, it } from "@jest/globals"
import { normalizeMediaDetailsInput } from "@/repositories/mediaRepository.js"

describe("normalizeMediaDetailsInput", () => {
    it("extracts and strips legacy keys while preserving valid subtype details", () => {
        const result = normalizeMediaDetailsInput({
            details: {
                subtype: "album",
                originalTitle: "  Original Album Title  ",
                firstReleaseDate: "2020-05-01",
                categories: ["Rock", "Indie"],
                imdbId: "tt1234567",
                mbReleaseGroupId: "rg-999",
                fetchedAt: "2026-01-01T00:00:00.000Z",
                url: "https://musicbrainz.org/release-group/rg-999",
                format: "Album",
                formatTags: ["Studio"],
            },
            provider: "musicbrainz",
            providerId: "rg-999",
            mediaTypeName: "music",
        })

        expect(result.subtype).toBe("album")
        expect(result.originalTitle).toBe("Original Album Title")
        expect(result.releaseDate).toEqual(new Date("2020-05-01"))
        expect(result.provider).toBe("musicbrainz")
        expect(result.providerId).toBe("rg-999")
        expect(result.validatedDetails).toEqual({
            format: "Album",
            formatTags: ["Studio"],
        })
        expect(result.externalIds).toEqual(
            expect.arrayContaining([
                { provider: "musicbrainz", externalId: "rg-999" },
                { provider: "imdb", externalId: "tt1234567" },
            ])
        )
    })

    it("preserves url on custom media when valid", () => {
        const result = normalizeMediaDetailsInput({
            details: {
                url: "https://example.com/custom-book",
                pageCount: 250,
            },
            provider: null,
            providerId: null,
            mediaTypeName: "book",
        })

        expect(result.provider).toBeNull()
        expect(result.providerId).toBeNull()
        expect(result.validatedDetails).toEqual({
            url: "https://example.com/custom-book",
            pageCount: 250,
        })
    })

    it("rejects unknown keys on strict schemas", () => {
        expect(() =>
            normalizeMediaDetailsInput({
                details: {
                    pageCount: 300,
                    unknownField: "not-allowed",
                },
                provider: "openlibrary",
                providerId: "OL123W",
                mediaTypeName: "book",
            })
        ).toThrow()

        expect(() =>
            normalizeMediaDetailsInput({
                details: {
                    url: "https://example.com/custom",
                    unknownCustomField: true,
                },
                provider: null,
                providerId: null,
                mediaTypeName: "book",
            })
        ).toThrow()
    })
})
