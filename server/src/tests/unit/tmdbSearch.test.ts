import { jest } from '@jest/globals'
import type { SpiedFunction } from 'jest-mock'
import {
    buildTmdbSearchUrl, buildTmdbDetailsUrl, mapTmdbMovie, parseTmdbDetails, TmdbSearchService, TMDB_MOVIE_GENRES,
    enrichTmdbOnLog, tmdbSearchService
} from '@/services/search/tmdbSearchService.js'
import prisma from '@/prismaClient.js'
import { tmdbMovieItemSchema, movieSearchQuerySchema } from '@/schemas/search/movieSchemas.js'
import { searchResultsSchema } from '@/schemas/search/searchSchemas.js'

const JWT = (() => {
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const header = b64({ alg: 'HS256', typ: 'JWT' })
    const payload = b64({ aud: 'a'.repeat(32), nbf: 1700000000, sub: '6'.repeat(24), scopes: ['api_read'], version: 1 })
    return `${header}.${payload}.${'s'.repeat(43)}`
})()
it('test JWT is realistic in length', () => { expect(JWT.length).toBeGreaterThanOrEqual(240) })
const V3 = '0123456789abcdef0123456789abcdef'

describe('buildTmdbSearchUrl', () => {
    it('sets base params and never a key', () => {
        const u = buildTmdbSearchUrl({ q: 'alien', page: 2 })
        expect(u.origin + u.pathname).toBe('https://api.themoviedb.org/3/search/movie')
        expect(u.searchParams.get('query')).toBe('alien')
        expect(u.searchParams.get('page')).toBe('2')
        expect(u.searchParams.get('include_adult')).toBe('false')
        expect(u.searchParams.get('language')).toBe('en-US')
        expect(u.searchParams.has('api_key')).toBe(false)
        expect(u.searchParams.has('primary_release_year')).toBe(false)
    })
    it('year only when set', () => {
        const u = buildTmdbSearchUrl({ q: 'alien', year: 1979 })
        expect(u.searchParams.get('primary_release_year')).toBe('1979')
        expect(u.searchParams.get('page')).toBe('1')
        expect(u.searchParams.has('api_key')).toBe(false)
    })
    it('anyReleaseYear filters on a release in any country instead', () => {
        const u = buildTmdbSearchUrl({ q: 'the cabin in the woods', year: 2011, anyReleaseYear: true })
        expect(u.searchParams.get('year')).toBe('2011')
        expect(u.searchParams.has('primary_release_year')).toBe(false)
    })
    it('details url appends credits', () => {
        const u = buildTmdbDetailsUrl(348)
        expect(u.pathname).toBe('/3/movie/348')
        expect(u.searchParams.get('append_to_response')).toBe('credits')
    })
})

describe('mapTmdbMovie', () => {
    const item = tmdbMovieItemSchema.parse({
        id: 348, title: 'Alien', original_title: 'Alien', original_language: 'en', release_date: '1979-05-25',
        overview: 'In space.', poster_path: '/p.jpg', genre_ids: [27, 878, 999999], vote_average: 8.2,
    })
    it('maps fields', () => {
        const r = mapTmdbMovie(item)
        expect(r).toMatchObject({
            title: 'Alien', creator: null, year: '1979', description: 'In space.', source: 'tmdb', sourceId: 'movie-348',
            imageUrl: 'https://image.tmdb.org/t/p/w342/p.jpg',
        })
        expect(r.details).toEqual({
            language: 'en', score: 8.2, scoreScale: 'tmdb_10',
        })
        expect(r.releaseDate).toBe('1979-05-25')
        expect(r.genres).toEqual(['Horror', 'Science Fiction'])
        expect(r.externalIds).toEqual([{ provider: 'tmdb', id: '348' }])
        expect(searchResultsSchema.parse([r])[0].mediaType).toBe('movie')
    })
    it('originalTitle only when it differs', () => {
        const r = mapTmdbMovie({ ...item, title: 'Spirited Away', original_title: '千と千尋の神隠し' })
        expect(r.originalTitle).toBe('千と千尋の神隠し')
    })
    it('empty release_date / null poster / unknown genres', () => {
        const r = mapTmdbMovie({ ...item, release_date: '', poster_path: null, genre_ids: [999999] })
        expect(r.year).toBeNull()
        expect(r.imageUrl).toBeNull()
        expect(r.genres).toBeUndefined()
    })
    it('all-null fields do not throw', () => {
        const r = mapTmdbMovie(tmdbMovieItemSchema.parse({ id: 1 }))
        expect(r).toMatchObject({ creator: null, year: null, description: null, imageUrl: null, sourceId: 'movie-1' })
        expect(searchResultsSchema.parse([r])[0].title).toBe('Unknown title')
    })
    it('falls back to original_title', () => {
        expect(mapTmdbMovie({ ...item, title: '' }).title).toBe('Alien')
    })
    it('genre map has 19 entries', () => {
        expect(Object.keys(TMDB_MOVIE_GENRES)).toHaveLength(19)
    })
})

describe('movieSearchQuerySchema', () => {
    it('defaults and validates', () => {
        expect(movieSearchQuerySchema.parse({ q: ' x ' })).toEqual({ q: 'x', page: 1, year: undefined })
        expect(movieSearchQuerySchema.parse({ q: 'x', year: '1999', page: '3' })).toMatchObject({ year: 1999, page: 3 })
        expect(movieSearchQuerySchema.parse({ q: 'x', year: '' }).year).toBeUndefined()
        expect(movieSearchQuerySchema.safeParse({ q: 'x', year: 'abc' }).success).toBe(false)
        expect(movieSearchQuerySchema.safeParse({ q: 'x', year: '1500' }).success).toBe(false)
        expect(movieSearchQuerySchema.safeParse({ q: 'x', page: '0' }).success).toBe(false)
        expect(movieSearchQuerySchema.safeParse({}).success).toBe(false)
    })
})

describe('parseTmdbDetails', () => {
    it('multiple directors, runtime, genres, imdb', () => {
        expect(parseTmdbDetails({
            runtime: 117, imdb_id: 'tt0078748', genres: [{ id: 27, name: 'Horror' }],
            credits: { crew: [{ job: 'Director', name: 'A' }, { job: 'Writer', name: 'W' }, { job: 'Director', name: 'B' }] },
        })).toEqual({ directors: ['A', 'B'], runtime: 117, genres: ['Horror'], imdbId: 'tt0078748' })
    })
    it('no director / missing runtime', () => {
        expect(parseTmdbDetails({ runtime: 0, credits: { crew: [{ job: 'Writer', name: 'W' }] } }))
            .toEqual({ directors: [], runtime: null, genres: null, imdbId: null })
        expect(parseTmdbDetails({})).toEqual({ directors: [], runtime: null, genres: null, imdbId: null })
    })
})

describe('TmdbSearchService error mapping', () => {
    let spy: SpiedFunction<typeof fetch>
    const svc = new TmdbSearchService()
    beforeEach(() => { jest.spyOn(svc, 'getUserApiKey').mockResolvedValue(V3) })
    afterEach(() => { spy.mockRestore(); jest.restoreAllMocks() })

    it('401 -> 400 with key message (never 401)', async () => {
        spy = jest.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 401 }))
        await expect(svc.searchMoviesTmdb('mock-user-1', 'x')).rejects.toMatchObject({
            status: 400, message: 'TMDB rejected your API key. Check it in Settings → API Keys.'
        })
    })
    it('429 -> retry once -> 503', async () => {
        spy = jest.spyOn(global, 'fetch').mockImplementation(async () => new Response('{}', { status: 429, headers: { 'Retry-After': '0.01' } }))
        spy.mockClear()
        await expect(svc.searchMoviesTmdb('mock-user-1', 'x')).rejects.toMatchObject({ status: 503 })
        expect(spy).toHaveBeenCalledTimes(2)
    })
    it('429 then 200 succeeds', async () => {
        spy = jest.spyOn(global, 'fetch')
            .mockResolvedValueOnce(new Response('{}', { status: 429, headers: { 'Retry-After': '0.01' } }))
            .mockResolvedValueOnce(new Response(JSON.stringify({ page: 1, total_pages: 1, results: [] }), { status: 200 }))
        await expect(svc.searchMoviesTmdb('mock-user-1', 'x')).resolves.toEqual({ results: [], nextStartIndex: null })
    })
    it('500 -> 502', async () => {
        spy = jest.spyOn(global, 'fetch').mockResolvedValue(new Response('{}', { status: 500 }))
        await expect(svc.searchMoviesTmdb('mock-user-1', 'x')).rejects.toMatchObject({ status: 502, message: 'TMDB search failed' })
    })
    it('timeout -> 504', async () => {
        spy = jest.spyOn(global, 'fetch').mockRejectedValue(new DOMException('timed out', 'TimeoutError'))
        await expect(svc.searchMoviesTmdb('mock-user-1', 'x')).rejects.toMatchObject({ status: 504 })
    })
    it('hang is aborted by the per-attempt signal -> 504', async () => {
        const realTimeout = AbortSignal.timeout.bind(AbortSignal)
        const t = jest.spyOn(AbortSignal, 'timeout').mockImplementation(() => realTimeout(20))
        spy = jest.spyOn(global, 'fetch').mockImplementation((_u, init) => new Promise((_res, rej) => {
            init!.signal!.addEventListener('abort', () => rej(init!.signal!.reason))
        }))
        await expect(svc.searchMoviesTmdb('mock-user-1', 'x')).rejects.toMatchObject({ status: 504 })
        t.mockRestore()
    })
    it('network error / bad shape -> 502', async () => {
        spy = jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('fetch failed'))
        await expect(svc.searchMoviesTmdb('mock-user-1', 'x')).rejects.toMatchObject({ status: 502 })
        spy.mockRestore()
        spy = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({ results: 'nope' }), { status: 200 }))
        await expect(svc.searchMoviesTmdb('mock-user-1', 'x')).rejects.toMatchObject({ status: 502 })
    })
    it('drops items without id; pagination', async () => {
        spy = jest.spyOn(global, 'fetch').mockImplementation(async () => new Response(JSON.stringify({
            page: 1, total_pages: 3, results: [{ title: 'no id' }, { id: 2, title: 'Two' }]
        }), { status: 200 }))
        const r = await svc.searchMoviesTmdb('mock-user-1', 'x', 1)
        expect(r.results.map(x => x.sourceId)).toEqual(['movie-2'])
        expect(r.nextStartIndex).toBe(2)
        expect((await svc.searchMoviesTmdb('mock-user-1', 'x', 3)).nextStartIndex).toBeNull()
    })
    it('sends Bearer header and User-Agent for JWT keys', async () => {
        jest.spyOn(svc, 'getUserApiKey').mockResolvedValue(JWT)
        spy = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify({ results: [] }), { status: 200 }))
        await svc.searchMoviesTmdb('mock-user-1', 'x')
        const init = spy.mock.calls[0][1] as { headers: Record<string, string> }
        expect(init.headers.Authorization).toBe(`Bearer ${JWT}`)
        expect(init.headers['User-Agent']).toMatch(/^MediaTracker/)
        expect(String(spy.mock.calls[0][0])).not.toContain('api_key')
    })
})

describe('findMovieWithMeta', () => {
    let spy: SpiedFunction<typeof fetch>
    const svc = new TmdbSearchService()
    beforeEach(() => { jest.spyOn(svc, 'getUserApiKey').mockResolvedValue(V3) })
    afterEach(() => { spy.mockRestore(); jest.restoreAllMocks() })

    const respondWith = (results: unknown[]) => {
        spy = jest.spyOn(global, 'fetch').mockResolvedValue(
            new Response(JSON.stringify({ page: 1, total_pages: 1, results }), { status: 200 })
        )
    }

    it('flags two exact-title movies within year ±1 and still returns the exact-year match', async () => {
        respondWith([
            { id: 2, title: 'Noise', original_title: 'Noise', release_date: '2025-01-01' },
            { id: 1, title: 'Noise', original_title: 'Noise', release_date: '2024-02-01' },
        ])
        const result = await svc.findMovieWithMeta('Noise', 2024, { apiKey: V3 })
        expect(result).toMatchObject({ ambiguous: true, candidateCount: 2 })
        expect(result.match?.sourceId).toBe('movie-1')
    })

    it('flags two films with the same title and the same year', async () => {
        respondWith([
            { id: 1, title: 'Noise', release_date: '2024-02-01' },
            { id: 2, title: 'Noise', release_date: '2024-09-01' },
        ])
        const result = await svc.findMovieWithMeta('Noise', 2024, { apiKey: V3 })
        expect(result).toMatchObject({ ambiguous: true, candidateCount: 2 })
        expect(result.match?.sourceId).toBe('movie-1')
    })

    it('is not ambiguous with a single exact-title movie', async () => {
        respondWith([{ id: 1, title: 'Noise', release_date: '2024-02-01' }])
        const result = await svc.findMovieWithMeta('Noise', 2024, { apiKey: V3 })
        expect(result).toMatchObject({ ambiguous: false, candidateCount: 1 })
        expect(result.match?.sourceId).toBe('movie-1')
    })

    it('returns no match and no ambiguity on network failure', async () => {
        spy = jest.spyOn(global, 'fetch').mockRejectedValue(new TypeError('fetch failed'))
        await expect(svc.findMovieWithMeta('Noise', 2024, { apiKey: V3 }))
            .resolves.toEqual({ match: null, ambiguous: false, candidateCount: 0 })
    })
})

describe('enrichTmdbOnLog TV', () => {
    const show = {
        mediaType: 'tv', subtype: 'show', source: 'tmdb', sourceId: 'tv:14693', title: 'The Show',
        creator: 'Creator', creators: [{ name: 'Creator', role: 'creator' }], genres: ['Drama'],
        details: {
            seasonCount: 5, networks: ['Net'], airingStatus: 'Returning Series', language: 'en', country: 'US',
        },
    }
    const tvData = () => ({
        source: 'tmdb', sourceId: 'tv:14693', creator: null as string | null,
        details: {} as Record<string, unknown>,
    })

    afterEach(() => { jest.restoreAllMocks() })

    it('fetches /tv for a new show without seasonCount and fills details, creators and genres', async () => {
        jest.spyOn(prisma.mediaExternalId, 'findMany').mockResolvedValue([] as never)
        const fetchSeasons = jest.spyOn(tmdbSearchService, 'fetchTvSeasons')
            .mockResolvedValue({ show, seasons: [] } as never)

        const mediaData = tvData()
        const result = await enrichTmdbOnLog('mock-user-1', mediaData)

        expect(result).toBeNull()
        expect(fetchSeasons).toHaveBeenCalledWith('mock-user-1', 14693)
        expect(mediaData.details).toMatchObject({
            seasonCount: 5, networks: ['Net'], airingStatus: 'Returning Series', language: 'en', country: 'US',
        })
        expect((mediaData as Record<string, unknown>).creator).toBe('Creator')
        expect((mediaData as Record<string, unknown>).creators).toEqual([{ name: 'Creator', role: 'creator' }])
        expect((mediaData as Record<string, unknown>).genres).toEqual(['Drama'])
    })

    it('skips fetching when seasonCount, episodeCount, and durationSec are already set on the incoming details', async () => {
        jest.spyOn(prisma.mediaExternalId, 'findMany').mockResolvedValue([] as never)
        const fetchSeasons = jest.spyOn(tmdbSearchService, 'fetchTvSeasons')

        const mediaData = tvData()
        mediaData.details = { seasonCount: 3, episodeCount: 24, durationSec: 2700 }
        const result = await enrichTmdbOnLog('mock-user-1', mediaData)

        expect(result).toBeNull()
        expect(fetchSeasons).not.toHaveBeenCalled()
    })

    it('skips fetching when an existing row already has seasonCount, episodeCount, and durationSec', async () => {
        jest.spyOn(prisma.mediaExternalId, 'findMany').mockResolvedValue([
            { provider: 'tmdb', externalId: 'tv:14693', media: { id: 'existing-tv' } },
        ] as never)
        jest.spyOn(prisma.media, 'findUnique').mockResolvedValue({
            id: 'existing-tv', creator: null, details: { seasonCount: 3, episodeCount: 24, durationSec: 2700 },
        } as never)
        const fetchSeasons = jest.spyOn(tmdbSearchService, 'fetchTvSeasons')

        const result = await enrichTmdbOnLog('mock-user-1', tvData())

        expect(result).toBeNull()
        expect(fetchSeasons).not.toHaveBeenCalled()
    })

    it('returns mediaType tv for an existing un-enriched show and does not throw when TMDB fails', async () => {
        jest.spyOn(prisma.mediaExternalId, 'findMany').mockResolvedValue([
            { provider: 'tmdb', externalId: 'tv:14693', media: { id: 'existing-tv' } },
        ] as never)
        jest.spyOn(prisma.media, 'findUnique').mockResolvedValue({
            id: 'existing-tv', creator: null, details: {},
        } as never)
        jest.spyOn(tmdbSearchService, 'fetchTvSeasons').mockResolvedValue({ show, seasons: [] } as never)

        const result = await enrichTmdbOnLog('mock-user-1', tvData())

        expect(result).toMatchObject({
            existingId: 'existing-tv',
            mediaType: 'tv',
            creator: 'Creator',
            creators: [{ name: 'Creator', role: 'creator' }],
            genres: ['Drama'],
            patch: { seasonCount: 5, networks: ['Net'], airingStatus: 'Returning Series', language: 'en', country: 'US' },
        })

        jest.spyOn(tmdbSearchService, 'fetchTvSeasons').mockRejectedValue(new Error('offline'))
        await expect(enrichTmdbOnLog('mock-user-1', tvData())).resolves.toBeNull()
    })
})

describe('TMDB TV season externalIds scoping', () => {
    afterEach(() => { jest.restoreAllMocks() })

    const rawShow = {
        id: 60625,
        name: 'Rick and Morty',
        first_air_date: '2013-12-02',
        seasons: [
            { season_number: 1, name: 'Season 1', episode_count: 11, air_date: '2013-12-02' },
            { season_number: 3, name: 'Season 3', episode_count: 10, air_date: '2017-04-01' },
        ],
    }

    it('getSeason scopes externalIds to tv:<showId>:s<seasonNumber> instead of bare show ID', async () => {
        const svc = new TmdbSearchService()
        jest.spyOn(svc, 'fetchWithAuth').mockResolvedValue(rawShow)

        const season = await svc.getSeason(60625, 1, { apiKey: V3 })
        expect(season.sourceId).toBe('tv:60625:s1')
        expect(season.externalIds).toEqual([{ provider: 'tmdb', id: 'tv:60625:s1' }])
    })

    it('fetchTvSeasons scopes each season externalIds to tv:<showId>:s<seasonNumber> while keeping bare show ID on show', async () => {
        const svc = new TmdbSearchService()
        jest.spyOn(svc, 'getUserApiKey').mockResolvedValue(V3)
        jest.spyOn(svc as unknown as { fetchJson: (u: URL, k: string) => Promise<unknown> }, 'fetchJson').mockResolvedValue(rawShow)
        jest.spyOn(prisma.mediaExternalId, 'findMany').mockResolvedValue([] as never)

        const { show, seasons } = await svc.fetchTvSeasons('mock-user-1', 60625)
        expect(show.externalIds).toEqual([{ provider: 'tmdb', id: '60625' }])
        expect(seasons.map(s => s.externalIds)).toEqual([
            [{ provider: 'tmdb', id: 'tv:60625:s1' }],
            [{ provider: 'tmdb', id: 'tv:60625:s3' }],
        ])
    })
})
