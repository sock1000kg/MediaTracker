import { describe, expect, it } from "vitest"
import { findLogForResult, isResultLogged, sourceLabel } from "./utils"

describe("sourceLabel", () => {
  it("maps anilist and mal labels", () => {
    expect(sourceLabel("anilist")).toBe("AniList")
    expect(sourceLabel("mal")).toBe("MyAnimeList")
    expect(sourceLabel("openlibrary")).toBe("Open Library")
    expect(sourceLabel("custom")).toBe("Custom")
    expect(sourceLabel(null)).toBe("Custom")
  })
})

describe("findLogForResult and isResultLogged", () => {
  const logs = [
    { id: 1, media: { provider: "mal", providerId: "anime-777" } },
    { id: 2, media: { provider: "mal", providerId: "manga-888" } },
    { id: 3, media: { provider: "anilist", providerId: "anime-100" } },
    { id: 4, media: { provider: "tmdb", providerId: "movie-50" } },
  ]

  it("matches identical source and sourceId", () => {
    expect(isResultLogged(logs, { source: "anilist", sourceId: "anime-100" })).toBe(true)
    expect(findLogForResult(logs, { source: "anilist", sourceId: "anime-100" })).toBe(logs[2])
    expect(isResultLogged(logs, { source: "anilist", sourceId: "anime-999" })).toBe(false)
  })

  it("dedupes anilist results against logged mal media via idMal", () => {
    const anilistAnimeMatch = {
      source: "anilist",
      sourceId: "anime-154587",
      details: { idMal: 777 },
      subtype: "anime",
      externalIds: [{ provider: "mal", id: "777" }],
    }
    expect(isResultLogged(logs, anilistAnimeMatch)).toBe(true)
    expect(findLogForResult(logs, anilistAnimeMatch)).toBe(logs[0])

    const anilistMangaMatch = {
      source: "anilist",
      sourceId: "manga-200",
      details: { idMal: 888 },
      subtype: "manga",
      externalIds: [{ provider: "mal", id: "888" }],
    }
    expect(isResultLogged(logs, anilistMangaMatch)).toBe(true)
    expect(findLogForResult(logs, anilistMangaMatch)).toBe(logs[1])

    const anilistNoMatch = {
      source: "anilist",
      sourceId: "anime-154587",
      details: { idMal: 999 },
      subtype: "anime",
      externalIds: [{ provider: "mal", id: "999" }],
    }
    expect(isResultLogged(logs, anilistNoMatch)).toBe(false)
    expect(findLogForResult(logs, anilistNoMatch)).toBeUndefined()
  })

  it("handles results without idMal or missing details", () => {
    expect(isResultLogged(logs, { source: "anilist", sourceId: "anime-999", details: null })).toBe(false)
    expect(isResultLogged(logs, { source: "anilist", sourceId: "anime-999", details: { idMal: null } })).toBe(false)
  })

  it("does not match a season log (even with bare show externalId) to a show result", () => {
    const legacySeasonLogs = [
      {
        id: 10,
        media: {
          provider: "tmdb",
          providerId: "tv:60625:s3",
          subtype: "season",
          externalIds: [{ provider: "tmdb", externalId: "60625" }],
        },
      },
    ]

    const showResult = {
      source: "tmdb",
      sourceId: "tv:60625",
      subtype: "show",
      externalIds: [{ provider: "tmdb", id: "60625" }],
    }

    expect(findLogForResult(legacySeasonLogs, showResult)).toBeUndefined()
  })

  it("does not match Season 3's log to Season 2 when seasons use scoped tv:<id>:s<n> externalIds", () => {
    const seasonLogs = [
      {
        id: 11,
        media: {
          provider: "tmdb",
          providerId: "tv:60625:s3",
          subtype: "season",
          externalIds: [{ provider: "tmdb", externalId: "tv:60625:s3" }],
        },
      },
    ]

    const season2 = {
      source: "tmdb",
      sourceId: "tv:60625:s2",
      subtype: "season",
      externalIds: [{ provider: "tmdb", id: "tv:60625:s2" }],
    }
    const season3 = {
      source: "tmdb",
      sourceId: "tv:60625:s3",
      subtype: "season",
      externalIds: [{ provider: "tmdb", id: "tv:60625:s3" }],
    }

    expect(findLogForResult(seasonLogs, season2)).toBeUndefined()
    expect(findLogForResult(seasonLogs, season3)).toBe(seasonLogs[0])
  })
})
