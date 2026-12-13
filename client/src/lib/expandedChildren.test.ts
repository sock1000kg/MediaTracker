import { describe, expect, it } from "vitest"
import type { Log, Media } from "@/types/mainTypes"
import type { MusicTrackResult, TvSeasonResult } from "@/types/search"
import {
  buildParentAlbumResult,
  buildParentShowResult,
  mergeAlbumTracks,
  mergeTvSeasons,
  resolveMusicBrainzIds,
  resolveTmdbId,
  type DbChild,
} from "./expandedChildren"

const makeMedia = (over: Partial<Media> = {}): Media => ({
  id: "media-1",
  userId: "user-1",
  title: "Test Media",
  mediaType: { id: "type-1", name: "music" } as Media["mediaType"],
  description: null,
  created_at: "2026-01-01T00:00:00Z",
  ...over,
})

const makeLog = (id: string, media: Media): Log => ({
  id,
  status: "completed",
  rating: 80,
  notes: "",
  logged_at: "2026-01-01T00:00:00Z",
  entries: [],
  entryCount: 0,
  tags: [],
  media,
})

describe("resolveTmdbId", () => {
  it("resolves 60625 when externalIds has a tv:-prefixed TMDB externalId", () => {
    const media = makeMedia({
      provider: "tmdb",
      providerId: "tv:60625",
      externalIds: [{ provider: "tmdb", externalId: "tv:60625" }],
    })

    expect(resolveTmdbId(media, {})).toBe(60625)
  })

  it("resolves 60625 when externalIds has a bare numeric TMDB externalId", () => {
    const media = makeMedia({
      provider: "tmdb",
      providerId: "tv:60625",
      externalIds: [{ provider: "tmdb", externalId: "60625" }],
    })

    expect(resolveTmdbId(media, {})).toBe(60625)
  })

  it("falls back to media.providerId when externalIds is empty", () => {
    const media = makeMedia({
      provider: "tmdb",
      providerId: "tv:60625",
      externalIds: [],
    })

    expect(resolveTmdbId(media, {})).toBe(60625)
  })
})

describe("resolveMusicBrainzIds", () => {
  it("extracts UUID providerId as mbid and externalIds musicbrainz entry as mbReleaseGroupId", () => {
    const mbid = "12345678-1234-1234-1234-1234567890ab"
    const releaseGroupId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"
    const media = makeMedia({
      provider: "musicbrainz",
      providerId: mbid,
      externalIds: [{ provider: "musicbrainz", externalId: releaseGroupId }],
    })

    expect(resolveMusicBrainzIds(media, {})).toEqual({
      mbid,
      mbReleaseGroupId: releaseGroupId,
    })
  })

  it("prefers trimmed details values over providerId and externalIds", () => {
    const media = makeMedia({
      providerId: "12345678-1234-1234-1234-1234567890ab",
      externalIds: [{ provider: "musicbrainz", externalId: "ext-rg-id" }],
    })

    expect(
      resolveMusicBrainzIds(media, {
        mbid: "  detail-mbid  ",
        mbReleaseGroupId: "  detail-rg-id  ",
      }),
    ).toEqual({
      mbid: "detail-mbid",
      mbReleaseGroupId: "detail-rg-id",
    })
  })
})

describe("mergeAlbumTracks", () => {
  const albumMedia = makeMedia({
    id: "album-1",
    title: "Test Album",
    subtype: "album",
    provider: "musicbrainz",
    providerId: "12345678-1234-1234-1234-1234567890ab",
  })
  const parentAlbumResult = buildParentAlbumResult(albumMedia, {}, resolveMusicBrainzIds(albumMedia, {}))

  const track = (index: number, title: string, mbRecordingId?: string): MusicTrackResult => ({
    mediaType: "music",
    subtype: "track",
    title,
    source: "musicbrainz",
    sourceId: mbRecordingId ?? `track-${index}`,
    details: {
      trackNumber: index,
      ...(mbRecordingId ? { mbRecordingId } : {}),
    },
  })

  it("matches by recording ID, position, and normalized title, emits unlogged tracks with parentMedia, and appends bonus tracks", () => {
    const logByRecId = makeLog("log-1", makeMedia({ id: "m-rec", title: "Track One (Remaster)" }))
    const logByPos = makeLog("log-2", makeMedia({ id: "m-pos", title: "Different Title" }))
    const logByTitle = makeLog("log-3", makeMedia({ id: "m-title", title: "Track Three!" }))
    const logBonus = makeLog("log-bonus", makeMedia({ id: "m-bonus", title: "Hidden Bonus Track" }))

    const dbChildren: DbChild[] = [
      {
        id: "m-rec",
        title: "Track One (Remaster)",
        position: 99,
        log: logByRecId,
        details: null,
        externalIds: [{ provider: "musicbrainz", externalId: "rec-id-1" }],
      },
      {
        id: "m-pos",
        title: "Different Title",
        position: 2,
        log: logByPos,
        details: null,
      },
      {
        id: "m-title",
        title: "Track Three!",
        position: null,
        log: logByTitle,
        details: null,
      },
      {
        id: "m-bonus",
        title: "Hidden Bonus Track",
        position: 10,
        log: logBonus,
        details: null,
      },
    ]

    const tracks: MusicTrackResult[] = [
      track(1, "Track One", "rec-id-1"),
      track(2, "Track Two"),
      track(3, "Track Three"),
      track(4, "Unlogged Track"),
    ]

    const merged = mergeAlbumTracks({ dbChildren, tracks, parentAlbumResult })

    expect(merged).toHaveLength(5)
    expect(merged[0]).toMatchObject({ id: "m-rec", log: logByRecId })
    expect(merged[1]).toMatchObject({ id: "m-pos", position: 2, log: logByPos })
    expect(merged[2]).toMatchObject({ id: "m-title", position: 3, log: logByTitle })
    expect(merged[3]).toMatchObject({
      id: "unlogged-track-track-4",
      title: "Unlogged Track",
      position: 4,
      log: null,
      unloggedMedia: tracks[3],
      parentMedia: parentAlbumResult,
    })
    expect(merged[4]).toMatchObject({ id: "m-bonus", title: "Hidden Bonus Track", position: 10, log: logBonus })
  })
})

describe("mergeTvSeasons", () => {
  const showMedia = makeMedia({
    id: "show-1",
    title: "The Show",
    subtype: "show",
    provider: "tmdb",
    providerId: "tv:14693",
  })
  const parentShowResult = buildParentShowResult(showMedia, 14693)

  const tmdbSeason = (seasonNumber: number): TvSeasonResult => ({
    mediaType: "tv",
    subtype: "season",
    title: `The Show: Season ${seasonNumber}`,
    source: "tmdb",
    sourceId: `tv:14693:s${seasonNumber}`,
    details: { seasonNumber },
  })

  it("merges TMDB seasons with logged children and preserves unmatched logged specials", () => {
    const s1Log = makeLog("log-s1", makeMedia({ id: "s1-media", title: "The Show: Season 1" }))
    const specialLog = makeLog("log-sp", makeMedia({ id: "sp-media", title: "The Show: Specials" }))

    const dbChildren: DbChild[] = [
      {
        id: "s1-media",
        title: "The Show: Season 1",
        position: 1,
        log: s1Log,
        details: { seasonNumber: 1 },
        providerId: "tv:14693:s1",
      },
      {
        id: "sp-media",
        title: "The Show: Specials",
        position: 0,
        log: specialLog,
        details: { seasonNumber: 0 },
        providerId: "tv:14693:s0",
      },
    ]

    const merged = mergeTvSeasons({
      media: showMedia,
      parentDetails: {},
      tmdbId: 14693,
      dbChildren,
      tmdbSeasons: [tmdbSeason(1), tmdbSeason(2)],
      parentShowResult,
    })

    expect(merged).toHaveLength(3)
    expect(merged[0]).toMatchObject({ id: "s1-media", title: "Season 1", position: 1, log: s1Log })
    expect(merged[1]).toMatchObject({
      id: "unlogged-season-tv:14693:s2",
      title: "Season 2",
      position: 2,
      log: null,
      parentMedia: parentShowResult,
    })
    expect(merged[2]).toMatchObject({ id: "sp-media", title: "Specials", position: 0, log: specialLog })
  })

  it("falls back to parentDetails.seasonCount when tmdbSeasons is null and preserves unmatched logged specials", () => {
    const s1Log = makeLog("log-s1", makeMedia({ id: "s1-media", title: "The Show: Season 1" }))
    const specialLog = makeLog("log-sp", makeMedia({ id: "sp-media", title: "The Show: Specials" }))

    const dbChildren: DbChild[] = [
      {
        id: "s1-media",
        title: "The Show: Season 1",
        position: 1,
        log: s1Log,
        details: { seasonNumber: 1 },
      },
      {
        id: "sp-media",
        title: "The Show: Specials",
        position: 0,
        log: specialLog,
        details: { seasonNumber: 0 },
      },
    ]

    const merged = mergeTvSeasons({
      media: showMedia,
      parentDetails: { seasonCount: 2 },
      tmdbId: 14693,
      dbChildren,
      tmdbSeasons: null,
      parentShowResult,
    })

    expect(merged).toHaveLength(3)
    expect(merged[0]).toMatchObject({ id: "s1-media", title: "Season 1", position: 1, log: s1Log })
    expect(merged[1]).toMatchObject({
      id: "unlogged-season-2",
      title: "Season 2",
      position: 2,
      log: null,
      parentMedia: parentShowResult,
    })
    expect(merged[1].unloggedMedia?.sourceId).toBe("tv:14693:s2")
    expect(merged[2]).toMatchObject({ id: "sp-media", title: "Specials", position: 0, log: specialLog })
  })
})
