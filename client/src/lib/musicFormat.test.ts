import { describe, expect, it } from "vitest"
import { releaseTypeLabel, trackPositionOf } from "./musicFormat"

describe("releaseTypeLabel", () => {
  it("formats a primary release type", () => {
    expect(releaseTypeLabel({ format: "Album" })).toBe("Album")
  })

  it("appends secondary format tags", () => {
    expect(releaseTypeLabel({ format: "EP", formatTags: ["Compilation", "Live"] })).toBe("EP · Compilation · Live")
  })

  it("returns null when format is missing or input is null", () => {
    expect(releaseTypeLabel({ formatTags: ["Live"] })).toBeNull()
    expect(releaseTypeLabel(null)).toBeNull()
  })
})

describe("trackPositionOf", () => {
  it("prefers details.trackNumber, then position, then fallback", () => {
    expect(trackPositionOf({ details: { trackNumber: 3 }, position: 5 }, 1)).toBe(3)
    expect(trackPositionOf({ details: {}, position: 5 }, 1)).toBe(5)
    expect(trackPositionOf({ details: null, position: null }, 2)).toBe(2)
  })
})
