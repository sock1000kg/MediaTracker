import { jest } from '@jest/globals'
import { OpenLibraryService, isJunkSubject } from '@/services/search/openLibrarySearchService.js'
import { promoteGoodreadsToOpenLibrary } from '@/services/openLibrarySyncService.js'
import { bookSearchQuerySchema } from '@/schemas/search/bookSchemas.js'

const svc = new OpenLibraryService()
const build = (q: string, page: number, f: object = {}) =>
    svc.buildSearchUrl(q, page, { sort: 'relevance', ...f })

describe('buildSearchUrl', () => {
    it('builds the base url with no filters', () => {
        const u = build('dune', 1)
        expect(u.origin + u.pathname).toBe('https://openlibrary.org/search.json')
        expect(u.searchParams.get('q')).toBe('dune')
        expect(u.searchParams.get('page')).toBe('1')
        expect(u.searchParams.get('limit')).toBe('20')
        expect(u.searchParams.get('fields')).toContain('subject')
        for (const k of ['author', 'subject', 'language', 'sort']) expect(u.searchParams.has(k)).toBe(false)
    })
    it('works when filters are undefined', () => {
        expect(svc.buildSearchUrl('dune', 2).searchParams.get('page')).toBe('2')
    })
    it('maps author, subject, language', () => {
        expect(build('x', 1, { author: 'herbert' }).searchParams.get('author')).toBe('herbert')
        expect(build('x', 1, { subject: 'fiction' }).searchParams.get('subject')).toBe('fiction')
        expect(build('x', 1, { language: 'eng' }).searchParams.get('language')).toBe('eng')
    })
    it('maps year range', () => {
        expect(build('dune', 1, { yearFrom: 1960, yearTo: 1990 }).searchParams.get('q'))
            .toBe('dune first_publish_year:[1960 TO 1990]')
    })
    it('uses * for a missing bound', () => {
        expect(build('dune', 1, { yearFrom: 1960 }).searchParams.get('q')).toContain('[1960 TO *]')
        expect(build('dune', 1, { yearTo: 1990 }).searchParams.get('q')).toContain('[* TO 1990]')
    })
    it('maps sort and omits relevance', () => {
        expect(build('x', 1, { sort: 'new' }).searchParams.get('sort')).toBe('new')
        expect(build('x', 1, { sort: 'old' }).searchParams.get('sort')).toBe('old')
        expect(build('x', 1, { sort: 'rating' }).searchParams.get('sort')).toBe('rating')
        expect(build('x', 1, { sort: 'relevance' }).searchParams.has('sort')).toBe(false)
    })
    it('url-encodes special characters', () => {
        const u = build('a&b=c', 1, { author: 'O\'Brien & Sons' })
        expect(u.toString()).not.toContain('a&b=c')
        expect(u.searchParams.get('q')).toBe('a&b=c')
        expect(u.searchParams.get('author')).toBe("O'Brien & Sons")
    })
})

describe('isJunkSubject', () => {
    it.each([
        'nyt:combined-print-and-e-book-fiction=2022-07-24',
        'nyt:hardcover-fiction',
        'a=b',
        'Accessible book', 'Protected DAISY', 'In library', 'Lending library',
        'Large type books', 'OverDrive', 'Internet Archive Wishlist', 'Open Library Staff Picks',
        'Fiction, psychological', 'Near and far eastern fiction (fictional works by one author)',
    ])('drops %s', s => expect(isJunkSubject(s)).toBe(true))

    it.each(['Science fiction', 'Fantasy', 'Libraries', 'Space opera'])(
        'keeps %s', s => expect(isJunkSubject(s)).toBe(false))
})

describe('mapResults', () => {
    const doc = (subject?: string[] | null) => ({ key: '/works/OL1W', title: 'T', subject })
    const cats = (subject?: string[] | null) => (svc.mapResults([doc(subject) as never])[0]?.genres ?? null)

    it('takes the first 3 after filtering and keeps others unchanged', () => {
        expect(cats(['Accessible book', 'In library', 'Science fiction', 'nyt:x=1', 'Dune', 'Space opera', 'Extra']))
            .toEqual(['Science fiction', 'Dune', 'Space opera'])
    })
    it('gives null when all junk or missing', () => {
        expect(cats(['Accessible book', 'nyt:a=b'])).toBeNull()
        expect(cats([])).toBeNull()
        expect(cats(null)).toBeNull()
        expect(cats(undefined)).toBeNull()
    })
})

describe('bookSearchQuerySchema', () => {
    it('applies defaults and treats empties as absent', () => {
        const r = bookSearchQuerySchema.parse({ q: ' dune ', author: '', yearFrom: '' })
        expect(r).toMatchObject({ q: 'dune', page: 1, sort: 'relevance' })
        expect(r.author).toBeUndefined()
        expect(r.yearFrom).toBeUndefined()
    })
    it.each([
        { q: 'ab' }, {}, { q: 'dune', language: 'english' }, { q: 'dune', language: 'ENG' },
        { q: 'dune', yearFrom: '2000', yearTo: '1990' }, { q: 'dune', sort: 'foo' },
        { q: 'dune', yearFrom: '-1' }, { q: 'dune', yearTo: '2101' }, { q: 'dune', page: '0' },
        { q: 'dune', author: 'a'.repeat(101) },
    ])('rejects %j', input => expect(bookSearchQuerySchema.safeParse(input).success).toBe(false))
})

describe('matched edition', () => {
    const doc = (extra: object) => ({ key: '/works/OL1W', title: "L'étranger", author_name: ['Albert Camus'], ...extra })

    it('requests the edition fields', () => {
        const fields = build('camus', 1).searchParams.get('fields')!
        for (const f of ['editions', 'editions.title', 'editions.language']) expect(fields.split(',')).toContain(f)
    })

    it("carries the best-matching edition's title and language, keeping the work title", () => {
        const [r] = svc.mapResults([doc({ editions: { docs: [{ title: 'The Stranger', language: ['eng'] }] } })] as never)
        expect(r.title).toBe("L'étranger")
        expect(r.edition).toEqual({ title: 'The Stranger', language: 'English' })
    })

    it('has no edition when Open Library names none', () => {
        const [r] = svc.mapResults([doc({})] as never)
        expect(r.edition).toBeUndefined()
        expect(r.altTitles).toBeUndefined()
    })

    it('extracts distinct edition titles with normalized languages into altTitles, excluding canonical title', () => {
        const [r] = svc.mapResults([doc({
            editions: {
                docs: [
                    { title: "L'étranger", language: ['fre'] },
                    { title: 'The Stranger', language: ['eng'] },
                    { title: 'the stranger', language: ['eng'] },
                    { title: 'Der Fremde', language: ['/languages/ger'] },
                    { title: 'El extranjero', language: ['spa'] },
                ],
            },
        })] as never)
        expect(r.altTitles).toEqual([
            { title: 'The Stranger', kind: 'alternate', language: 'English' },
            { title: 'Der Fremde', kind: 'alternate', language: 'German' },
            { title: 'El extranjero', kind: 'alternate', language: 'Spanish' },
        ])
        expect(r.edition).toEqual({ title: "L'étranger", language: 'French' })
    })
})

describe('promoteGoodreadsToOpenLibrary altTitles', () => {
    it('writes Open Library edition titles to MediaAltTitle additively without adding raw Goodreads title', async () => {
        const mediaAltTitleDeleteMany = jest.fn(async () => ({ count: 0 }))
        const mediaAltTitleCount = jest.fn(async () => 0)
        const mediaAltTitleCreateMany = jest.fn(async () => ({ count: 2 }))
        const mockDb = {
            mediaExternalId: {
                findFirst: jest.fn(async () => null),
                createMany: jest.fn(async () => ({ count: 0 })),
            },
            media: {
                findFirst: jest.fn(async () => null),
                findUnique: jest.fn(async () => ({ user: { username: 'system' } })),
                update: jest.fn(async () => ({})),
            },
            mediaAltTitle: {
                deleteMany: mediaAltTitleDeleteMany,
                count: mediaAltTitleCount,
                createMany: mediaAltTitleCreateMany,
            },
            mediaGenre: {
                findMany: jest.fn(async () => []),
                createMany: jest.fn(async () => ({ count: 0 })),
            },
            genre: {
                findMany: jest.fn(async () => []),
                upsert: jest.fn(),
            },
            mediaCreator: {
                findMany: jest.fn(async () => []),
                createMany: jest.fn(async () => ({ count: 0 })),
            },
            creator: {
                findMany: jest.fn(async () => []),
                upsert: jest.fn(),
            },
        }

        const outcome = await promoteGoodreadsToOpenLibrary(
            {
                id: 'media-1',
                title: 'Raw Goodreads Edition Title (Series, #1)',
                year: 1942,
                description: null,
                imageUrl: null,
                creator: 'Albert Camus',
                providerId: 'gr-123',
            },
            {
                key: '/works/OL1W',
                title: "L'étranger",
                editions: {
                    docs: [
                        { title: "L'étranger", language: ['fre'] },
                        { title: 'The Stranger', language: ['eng'] },
                        { title: 'Der Fremde', language: ['/languages/ger'] },
                    ],
                },
            } as never,
            { db: mockDb as never }
        )

        expect(outcome).toEqual({ outcome: 'promoted' })
        // replaceAlternates must remain omitted/false so only kind:"original" is cleared
        expect(mediaAltTitleDeleteMany).toHaveBeenCalledWith({
            where: { mediaId: 'media-1', kind: 'original' },
        })
        expect(mediaAltTitleCreateMany).toHaveBeenCalledWith({
            data: [
                {
                    mediaId: 'media-1',
                    title: 'The Stranger',
                    titleKey: 'the stranger',
                    kind: 'alternate',
                    language: 'English',
                },
                {
                    mediaId: 'media-1',
                    title: 'Der Fremde',
                    titleKey: 'der fremde',
                    kind: 'alternate',
                    language: 'German',
                },
            ],
            skipDuplicates: true,
        })
    })
})
