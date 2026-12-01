import fs from "fs"
import path from "path"
import { fileURLToPath } from "url"
import dotenv from "dotenv"
import { DEMO_PICKS, DEMO_COLLECTIONS, DemoPick } from "../src/tests/fixtures/demo/picks.js"
import { anilistThrottle, mapAniListMedia } from "../src/services/search/anilistSearchService.js"
import { tmdbSearchService } from "../src/services/search/tmdbSearchService.js"
import { rawgSearchService, mapRawgGame } from "../src/services/search/rawgSearchService.js"
import { musicSearchService } from "../src/services/search/musicSearchService.js"
import { musicBrainzClient, creditName, extractReleaseGroupGenres } from "../src/services/search/musicBrainzClient.js"
import { SearchResult } from "../src/schemas/search/searchSchemas.js"
import { createUserAgentHeader } from "../src/utilities.js"
import { parseMalExport, defaultAniListResolver } from "../src/services/imports/malImportService.js"
import {
    unzipLetterboxdExport,
    mergeLetterboxdFiles,
    letterboxdFilmKey,
    resolveLetterboxdFilmsWithKey,
} from "../src/services/imports/letterboxdImportService.js"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// Load env: try server/.env first, then fallback to .env
const serverEnvPath = path.resolve(__dirname, "../.env")
if (fs.existsSync(serverEnvPath)) {
    dotenv.config({ path: serverEnvPath })
} else {
    dotenv.config()
}

const onlyFlag = process.argv.find(arg => arg.startsWith("--only="))?.split("=")[1]

const tmdbKey = process.env.TMDB_API_KEY
const rawgKey = process.env.RAWG_API_KEY

if (onlyFlag === "letterboxd") {
    if (!tmdbKey) {
        console.error("BLOCKED: Missing required API key in environment: TMDB_API_KEY")
        process.exit(1)
    }
} else if (onlyFlag !== "music") {
    const missing: string[] = []
    if (!tmdbKey) missing.push("TMDB_API_KEY")
    if (!rawgKey) missing.push("RAWG_API_KEY")

    if (missing.length > 0) {
        console.error(`BLOCKED: Missing required API keys in environment: ${missing.join(", ")}`)
        console.error(`Please set ${missing.join(", ")} in server/.env before building the demo fixture.`)
        process.exit(1)
    }
}

// Wire keys to service singletons
tmdbSearchService.getUserApiKey = async () => tmdbKey!
rawgSearchService.getUserApiKey = async () => rawgKey!

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

async function resolveAniList(pick: DemoPick): Promise<SearchResult> {
    const id = Number(pick.lookup.id)
    const type = pick.lookup.kind === "manga" ? "MANGA" : "ANIME"
    const mode = pick.lookup.kind === "manga" ? "manga" : "anime"

    const query = `query ($id: Int, $type: MediaType) {
      Media(id: $id, type: $type) {
        id
        idMal
        type
        format
        title {
          romaji
          english
          native
        }
        episodes
        duration
        chapters
        volumes
        startDate {
          year
        }
        averageScore
        genres
        tags {
          name
          rank
          isAdult
          isGeneralSpoiler
          isMediaSpoiler
        }
        studios(isMain: true) {
          nodes {
            name
          }
        }
        staff(perPage: 4, sort: RELEVANCE) {
          edges {
            role
            node {
              name {
                full
              }
            }
          }
        }
        coverImage {
          extraLarge
          large
        }
        siteUrl
        description(asHtml: false)
      }
    }`

    const res = await anilistThrottle(() =>
        fetch("https://graphql.anilist.co", {
            method: "POST",
            headers: {
                ...(createUserAgentHeader().headers as Record<string, string>),
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ query, variables: { id, type } }),
            signal: AbortSignal.timeout(10000),
        })
    )
    if (!res.ok) throw new Error(`AniList returned status ${res.status} for ID ${id}`)
    const json = await res.json()
    if (!json.data?.Media) throw new Error(`AniList media not found for ID ${id}`)
    return mapAniListMedia(mode, json.data.Media)
}

async function resolveTmdbTv(pick: DemoPick): Promise<{ media: SearchResult; parent?: SearchResult }> {
    const tmdbId = Number(pick.lookup.id)
    const { show, seasons } = await tmdbSearchService.fetchTvSeasons(0, tmdbId)
    if (pick.lookup.kind === "show") {
        return { media: show }
    }
    const targetSeasonNum = pick.lookup.seasonNumber ?? 1
    const season = seasons.find(s => (s.metadata as { seasonNumber?: number })?.seasonNumber === targetSeasonNum)
    if (!season) {
        throw new Error(`Season ${targetSeasonNum} not found for TMDB TV show ${tmdbId}`)
    }
    return { media: season, parent: show }
}

async function resolveTmdb(pick: DemoPick, key: string): Promise<SearchResult> {
    // The same lookup a refresh makes: title, directors, genres, runtime and the IMDb id
    return tmdbSearchService.getMovie(Number(pick.lookup.id), { apiKey: key })
}

async function resolveRawg(pick: DemoPick, key: string): Promise<SearchResult> {
    const rawgId = Number(pick.lookup.id)
    const url = new URL(`https://api.rawg.io/api/games/${rawgId}`)
    url.searchParams.set("key", key)

    const res = await fetch(url.toString(), {
        headers: createUserAgentHeader().headers as Record<string, string>,
        signal: AbortSignal.timeout(10000),
    })
    if (!res.ok) throw new Error(`RAWG returned status ${res.status} for ID ${rawgId}`)
    const rawGame = await res.json()
    const mapped = mapRawgGame(rawGame)

    const details = await rawgSearchService.fetchGameDetails(0, rawgId)
    const developers = details.developers.length ? details.developers.join(", ") : null
    mapped.creator = developers
    mapped.description = details.description ?? mapped.description
    mapped.metadata = {
        ...(mapped.metadata as object),
        publishers: details.publishers.length ? details.publishers : null,
        categories: details.categories ?? (mapped.metadata as { categories?: string[] | null })?.categories ?? null,
    }
    return mapped
}

/** Lowercased, accents and punctuation dropped: "Ágætis byrjun" matches "Agaetis Byrjun". */
const norm = (text: string | null | undefined) =>
    (text ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9æøðþ]+/g, " ").trim()

const albumCache = new Map<string, SearchResult>()

/** Stored track details hold only the duration: a search result's album id must not become the track's id. */
const trackDetails = (track: SearchResult) => {
    const durationSec = (track.details as { durationSec?: number } | null | undefined)?.durationSec
    return durationSec ? { durationSec } : null
}

/**
 * The album as a log would store it: the release group found by search, then its MusicBrainz
 * title, artist credit, first release date, genres and format, as enrichMusicOnLog does.
 * A pick that matches nothing exactly fails the build instead of storing the wrong album.
 */
async function resolveAlbum(artist: string, title: string): Promise<SearchResult> {
    const key = `${norm(artist)}|${norm(title)}`
    const cached = albumCache.get(key)
    if (cached) return cached

    // Search can rank a same-named single or reissue first: prefer a plain album (no compilation/live tags)
    const { items } = await musicBrainzClient.searchReleaseGroups(`${title} ${artist}`, 1)
    const candidates = items.filter(rg => norm(creditName(rg["artist-credit"])).includes(norm(artist)))
    const exact = candidates.filter(rg => norm(rg.title) === norm(title))
    const isPlainAlbum = (rg: (typeof items)[number]) => rg["primary-type"] === "Album" && !rg["secondary-types"]?.length
    const picked = exact.find(isPlainAlbum) ?? exact.find(rg => rg["primary-type"] === "Album") ?? exact[0]
        ?? candidates.find(rg => norm(rg.title).includes(norm(title)))
    if (!picked) throw new Error(`No MusicBrainz album found for ${artist} - ${title}`)
    const match: SearchResult = {
        mediaType: "music",
        subtype: "album",
        title: picked.title,
        creator: creditName(picked["artist-credit"]),
        year: null,
        description: null,
        source: "musicbrainz",
        sourceId: picked.id,
        imageUrl: musicBrainzClient.getCoverArtUrl(picked.id),
        externalIds: [{ provider: "musicbrainz", id: picked.id }],
    }

    const rg = await musicBrainzClient.getReleaseGroup(match.sourceId)
    if (!rg) throw new Error(`MusicBrainz release group ${match.sourceId} (${artist} - ${title}) could not be fetched`)
    const credit = creditName(rg["artist-credit"]) ?? match.creator
    const date = rg["first-release-date"]
    const album: SearchResult = {
        ...match,
        title: rg.title || match.title,
        creator: credit,
        creators: credit ? [{ name: credit, role: "artist" }] : undefined,
        year: date && /^\d{4}/.test(date) ? date.slice(0, 4) : match.year,
        releaseDate: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
        genres: extractReleaseGroupGenres(rg.genres),
        subtype: "album",
        // The release-group id is the providerId and an external id already; stored details allow only these
        details: {
            ...(rg["primary-type"] ? { format: rg["primary-type"] } : {}),
            ...(rg["secondary-types"]?.length ? { formatTags: rg["secondary-types"] } : {}),
        },
    }
    albumCache.set(key, album)
    return album
}

async function resolveMusicBrainz(pick: DemoPick): Promise<{ media: SearchResult; parent?: SearchResult }> {
    const kind = pick.lookup.kind === "track" ? "track" : "album"
    const artist = pick.lookup.artist!
    const title = pick.lookup.title!

    if (kind === "album") return { media: await resolveAlbum(artist, title) }

    if (pick.lookup.album) {
        // A track on an album hangs off that album's release group, as a log from its tracklist does
        const parent = await resolveAlbum(artist, pick.lookup.album)
        const { tracks } = await musicSearchService.fetchAlbumTracks(artist, pick.lookup.album, undefined, parent.sourceId)
        const match = tracks.find(t => norm(t.title) === norm(title))
        if (!match) throw new Error(`Track ${title} not found on MusicBrainz album ${pick.lookup.album} by ${artist}`)
        const media: SearchResult = {
            ...match,
            creator: match.creator || parent.creator,
            imageUrl: match.imageUrl ?? parent.imageUrl,
            year: match.year ?? parent.year,
            subtype: "track",
            details: trackDetails(match),
        }
        return { media, parent }
    }

    const res = await musicSearchService.searchTracks(`${title} ${artist}`, 1)
    // The same song has many recordings (remasters, compilations): the earliest is the original
    const match = res.results
        .filter(r => norm(r.title) === norm(title) && norm(r.creator).includes(norm(artist)))
        .sort((a, b) => Number(a.year ?? 9999) - Number(b.year ?? 9999))[0]
    if (!match) throw new Error(`No MusicBrainz track found for ${artist} - ${title}`)
    const media: SearchResult = { ...match, subtype: "track", details: trackDetails(match) }
    if (!media.imageUrl) {
        const trackCover = await musicBrainzClient.resolveTrackCover(media.creator || artist, media.title)
        if (trackCover.status === "found") media.imageUrl = trackCover.imageUrl
    }
    return { media }
}

export interface DemoFixtureItem {
    mediaTypeName: string
    media: SearchResult
    parent?: SearchResult
    log: DemoPick["log"]
    collections: string[]
}

export interface DemoFixture {
    collections: typeof DEMO_COLLECTIONS
    items: DemoFixtureItem[]
}

async function buildMalCache() {
    console.log("Building MAL AniList cache from user exports...")
    const animePath = path.resolve(__dirname, "../src/tests/fixtures/demo/exports/mal-anime.xml")
    const mangaPath = path.resolve(__dirname, "../src/tests/fixtures/demo/exports/mal-manga.xml")

    const animeBuf = fs.readFileSync(animePath)
    const mangaBuf = fs.readFileSync(mangaPath)

    const parsedAnime = parseMalExport(animeBuf)
    const parsedManga = parseMalExport(mangaBuf)

    console.log(`Resolving ${parsedAnime.entries.length} anime MAL entries via AniList...`)
    const animeMap = await defaultAniListResolver(parsedAnime.entries.map(e => e.malId), "anime")
    console.log(`Resolved ${animeMap.size}/${parsedAnime.entries.length} anime entries`)

    console.log(`Resolving ${parsedManga.entries.length} manga MAL entries via AniList...`)
    const mangaMap = await defaultAniListResolver(parsedManga.entries.map(e => e.malId), "manga")
    console.log(`Resolved ${mangaMap.size}/${parsedManga.entries.length} manga entries`)

    const cache: { anime: Record<string, SearchResult>; manga: Record<string, SearchResult> } = {
        anime: Object.fromEntries(animeMap.entries()),
        manga: Object.fromEntries(mangaMap.entries()),
    }

    const cacheJson = JSON.stringify(cache, null, 2)
    // Security check
    if (/api_key=/i.test(cacheJson) || /[?&]key=/i.test(cacheJson)) {
        throw new Error("SECURITY CHECK FAILED: Found api_key= or key= in the generated cache JSON!")
    }

    const cachePath = path.resolve(__dirname, "../src/tests/fixtures/demo/mal-anilist-cache.json")
    fs.writeFileSync(cachePath, cacheJson, "utf-8")
    console.log(`Successfully wrote MAL cache to ${cachePath}`)
}

async function buildLetterboxdCache(): Promise<string[]> {
    console.log("Building Letterboxd TMDB cache from user exports...")
    const letterboxdPath = path.resolve(__dirname, "../src/tests/fixtures/demo/exports/letterboxd.zip")
    if (!fs.existsSync(letterboxdPath)) {
        throw new Error(`Letterboxd export not found at ${letterboxdPath}`)
    }

    const zipBuf = fs.readFileSync(letterboxdPath)
    const files = unzipLetterboxdExport(zipBuf)
    const merged = mergeLetterboxdFiles(files)

    console.log(`Resolving ${merged.length} Letterboxd films via TMDB...`)
    const films = merged.map(f => ({ name: f.name, year: f.year }))
    const resolvedMap = await resolveLetterboxdFilmsWithKey(films, tmdbKey!)

    const cache: Record<string, SearchResult> = {}
    const unmatched: string[] = []

    for (const f of films) {
        const key = letterboxdFilmKey(f.name, f.year)
        const match = resolvedMap.get(key)
        if (match) {
            cache[key] = match
        } else {
            unmatched.push(`${f.name} (${f.year ?? "unknown"})`)
        }
    }

    console.log(`Resolved ${Object.keys(cache).length}/${films.length} Letterboxd entries`)
    if (unmatched.length > 0) {
        console.log(`Unmatched films (${unmatched.length}):`, unmatched)
    }

    const cacheJson = JSON.stringify(cache, null, 2)
    // Security check
    if (/api_key=/i.test(cacheJson) || /[?&]key=/i.test(cacheJson)) {
        throw new Error("SECURITY CHECK FAILED: Found api_key= or key= in the generated cache JSON!")
    }
    if (tmdbKey && cacheJson.includes(tmdbKey)) {
        throw new Error("SECURITY CHECK FAILED: TMDB_API_KEY leaked into the cache JSON!")
    }

    const cachePath = path.resolve(__dirname, "../src/tests/fixtures/demo/letterboxd-tmdb-cache.json")
    fs.writeFileSync(cachePath, cacheJson, "utf-8")
    console.log(`Successfully wrote Letterboxd TMDB cache to ${cachePath}`)

    return unmatched
}

async function buildFixture() {
    await buildMalCache()
    await buildLetterboxdCache()

    console.log(`Building demo fixture for ${DEMO_PICKS.length} picks...`)
    const items: DemoFixtureItem[] = []

    for (let i = 0; i < DEMO_PICKS.length; i++) {
        const pick = DEMO_PICKS[i]
        const label = `[${i + 1}/${DEMO_PICKS.length}] ${pick.mediaTypeName} - ${pick.lookup.title || pick.lookup.id}`
        console.log(`Resolving ${label}...`)

        let resolved: { media: SearchResult; parent?: SearchResult }
        if (pick.mediaTypeName === "tv") {
            resolved = await resolveTmdbTv(pick)
        } else if (pick.provider === "anilist") {
            resolved = { media: await resolveAniList(pick) }
        } else if (pick.provider === "tmdb") {
            resolved = { media: await resolveTmdb(pick, tmdbKey!) }
        } else if (pick.provider === "rawg") {
            resolved = { media: await resolveRawg(pick, rawgKey!) }
        } else if (pick.provider === "musicbrainz") {
            resolved = await withBackoff(() => resolveMusicBrainz(pick))
        } else {
            throw new Error(`Unknown provider ${(pick as DemoPick).provider}`)
        }

        items.push({
            mediaTypeName: pick.mediaTypeName,
            media: resolved.media,
            parent: resolved.parent,
            log: pick.log,
            collections: pick.collections || [],
        })

        await sleep(350)
    }

    const fixture: DemoFixture = {
        collections: DEMO_COLLECTIONS,
        items,
    }

    const jsonStr = JSON.stringify(fixture, null, 2)

    // Security check: ensure no API keys or URLs containing api_key=/key= leaked into the JSON
    if (/api_key=/i.test(jsonStr) || /[?&]key=/i.test(jsonStr)) {
        throw new Error("SECURITY CHECK FAILED: Found api_key= or key= in the generated fixture JSON!")
    }
    if (tmdbKey && jsonStr.includes(tmdbKey)) {
        throw new Error("SECURITY CHECK FAILED: TMDB_API_KEY leaked into the fixture JSON!")
    }
    if (rawgKey && jsonStr.includes(rawgKey)) {
        throw new Error("SECURITY CHECK FAILED: RAWG_API_KEY leaked into the fixture JSON!")
    }

    const outputPath = path.resolve(__dirname, "../src/tests/fixtures/demo/demo-media.json")
    fs.writeFileSync(outputPath, jsonStr, "utf-8")
    console.log(`Successfully wrote demo fixture with ${items.length} items to ${outputPath}`)
}

/** MusicBrainz answers a busy spell with 503s: a batch of ~50 lookups waits it out instead of failing. */
async function withBackoff<T>(run: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
        try {
            return await run()
        } catch (err) {
            if (attempt >= 4 || !(err instanceof Error) || !/unavailable|status 503/i.test(err.message)) throw err
            console.log(`  MusicBrainz is busy, retrying in ${attempt * 10}s...`)
            await sleep(attempt * 10_000)
        }
    }
}

/** Re-resolves only the MusicBrainz picks; every other fixture item is kept as it is. */
async function rebuildMusic() {
    const outputPath = path.resolve(__dirname, "../src/tests/fixtures/demo/demo-media.json")
    const fixture = JSON.parse(fs.readFileSync(outputPath, "utf-8")) as DemoFixture
    if (fixture.items.length !== DEMO_PICKS.length) {
        throw new Error(`demo-media.json has ${fixture.items.length} items but there are ${DEMO_PICKS.length} picks: run a full build`)
    }
    for (let i = 0; i < DEMO_PICKS.length; i++) {
        const pick = DEMO_PICKS[i]
        if (pick.provider !== "musicbrainz") continue
        console.log(`Resolving [${i + 1}/${DEMO_PICKS.length}] music - ${pick.lookup.artist} - ${pick.lookup.title}...`)
        const resolved = await withBackoff(() => resolveMusicBrainz(pick))
        fixture.items[i] = { ...fixture.items[i], media: resolved.media, parent: resolved.parent }
    }
    fs.writeFileSync(outputPath, JSON.stringify(fixture, null, 2), "utf-8")
    console.log(`Rewrote the music items in ${outputPath}`)
}

async function main() {
    if (onlyFlag === "letterboxd") {
        await buildLetterboxdCache()
        return
    }
    if (onlyFlag === "music") {
        await rebuildMusic()
        return
    }
    await buildFixture()
}

main().catch(err => {
    console.error("Fixture build failed:", err)
    process.exit(1)
})
