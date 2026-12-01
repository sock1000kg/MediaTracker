import { describe, expect, it } from "vitest"
import { releaseTypeLabel } from "./musicFormat"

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
