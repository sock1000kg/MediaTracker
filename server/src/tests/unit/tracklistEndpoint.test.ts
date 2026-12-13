import { jest } from '@jest/globals'
import { musicBrainzSearchService } from '@/services/search/musicBrainzSearchService.js'
import { musicBrainzClient } from '@/services/search/musicBrainzClient.js'
import prisma from '@/prismaClient.js'

describe('Tracklist Resolution and Fetching', () => {
    beforeEach(() => {
        jest.restoreAllMocks()
        jest.spyOn(prisma.userLogs, 'findFirst').mockResolvedValue(null)
    })

    it('fetches tracks from MusicBrainz by mbid', async () => {
        const mbRelease = {
            id: 'mbid-obscure',
            title: 'Obscure Album',
            date: '2020-05-01',
            'artist-credit': [{ name: 'Obscure Artist' }],
            media: [
                {
                    position: 1,
                    tracks: [
                        {
                            id: 'mb-trk-1',
                            position: 1,
                            title: 'Track A',
                            length: 200000,
                        },
                        {
                            id: 'mb-trk-2',
                            position: 2,
                            title: 'Track B',
                            length: 150000,
                        },
                    ],
                },
            ],
        }

        jest.spyOn(musicBrainzClient, 'getRelease').mockResolvedValue(mbRelease)
        jest.spyOn(prisma.mediaExternalId, 'findMany').mockResolvedValue([])

        const res = await musicBrainzSearchService.fetchAlbumTracks('Obscure Artist', 'Obscure Album', 'mbid-obscure')

        expect(res.provider).toBe('musicbrainz')
        expect(res.tracks).toHaveLength(2)
        expect(res.tracks[0].title).toBe('Track A')
        expect(res.tracks[0].source).toBe('musicbrainz')
        expect(res.tracks[0].mediaType).toBe('music')
        expect(res.tracks[0].sourceId).toBe('mb-trk-1')
        expect(res.tracks[0].details).toMatchObject({
            durationSec: 200,
        })
    })

    it('a release-group id sent as mbid still gives the album under its release group, with its cover', async () => {
        const rgId = '11111111-2222-3333-4444-555555555555'
        const mbRelease = {
            id: 'release-of-the-group',
            title: 'Loveless',
            date: '1991-11-04',
            'artist-credit': [{ name: 'my bloody valentine' }],
            'release-group': { id: rgId },
            media: [{ position: 1, tracks: [{ id: 'mb-trk-1', position: 1, title: 'Only Shallow', length: 257000 }] }],
        }
        jest.spyOn(musicBrainzClient, 'getRelease').mockResolvedValue(null)
        jest.spyOn(musicBrainzClient, 'getReleaseByReleaseGroup').mockResolvedValue(mbRelease)
        jest.spyOn(prisma.mediaExternalId, 'findMany').mockResolvedValue([])

        const res = await musicBrainzSearchService.fetchAlbumTracks('my bloody valentine', 'Loveless', rgId)

        expect(res.album.sourceId).toBe(rgId)
        expect(res.album.imageUrl).toBe(`https://coverartarchive.org/release-group/${rgId}/front-250`)
        expect(res.tracks[0].imageUrl).toBe(`https://coverartarchive.org/release-group/${rgId}/front-250`)
    })

    it('returns empty tracks and provider null when MusicBrainz has no tracks', async () => {
        jest.spyOn(musicBrainzClient, 'getRelease').mockResolvedValue(null)
        jest.spyOn(musicBrainzClient, 'searchRelease').mockResolvedValue(null)

        const res = await musicBrainzSearchService.fetchAlbumTracks('Unknown', 'Empty Album')

        expect(res.provider).toBeNull()
        expect(res.tracks).toEqual([])
        expect(res.album.title).toBe('Empty Album')
        expect(res.album.source).toBe('musicbrainz')
    })

    it('populates myLog and inLibrary when user has rated a track', async () => {
        const mbRelease = {
            id: 'mb-rel-souvlaki',
            title: 'Souvlaki',
            date: '1993-05-17',
            'artist-credit': [{ name: 'Slowdive' }],
            media: [
                {
                    position: 1,
                    tracks: [
                        { id: 'mb-trk-alison', position: 1, title: 'Alison', length: 231000 },
                        { id: 'mb-trk-machine', position: 2, title: 'Machine Gun', length: 268000 },
                    ],
                },
            ],
        }

        jest.spyOn(musicBrainzClient, 'searchRelease').mockResolvedValue('mb-rel-souvlaki')
        jest.spyOn(musicBrainzClient, 'getRelease').mockResolvedValue(mbRelease)

        const fakeExt = [
            { mediaId: '018f0000-0000-7000-8000-000000000101', externalId: 'mb-trk-alison' },
            { mediaId: '018f0000-0000-7000-8000-000000000102', externalId: 'mb-trk-machine' },
        ]

        jest.spyOn(prisma.mediaExternalId, 'findMany').mockResolvedValue(fakeExt as never)
        jest.spyOn(prisma.mediaExternalId, 'findFirst').mockResolvedValue(null)
        jest.spyOn(prisma.userLogs, 'findMany').mockResolvedValue([
            { id: '018f0000-0000-7000-8000-000000000501', mediaId: '018f0000-0000-7000-8000-000000000101', rating: 95, status: 'completed', _count: { entries: 3 } },
        ] as never)

        const res = await musicBrainzSearchService.fetchAlbumTracks(
            'Slowdive',
            'Souvlaki',
            undefined,
            undefined,
            '018f0000-0000-7000-8000-000000000042'
        )

        expect(res.tracks).toHaveLength(2)
        // Alison has log
        expect(res.tracks[0].inLibrary).toBe(true)
        expect(res.tracks[0].myLog).toEqual({
            id: '018f0000-0000-7000-8000-000000000501',
            rating: 95,
            status: 'completed',
            entryCount: 3,
        })
        // Machine Gun has media in DB but no user log
        expect(res.tracks[1].inLibrary).toBe(false)
        expect(res.tracks[1].myLog).toBeNull()
    })

    it('T1: accepts a release group and returns its tracks (MusicBrainz mocked)', async () => {
        const mbRelease = {
            id: 'mb-rel-early',
            title: 'Loveless',
            date: '1991-11-04',
            'artist-credit': [{ name: 'my bloody valentine' }],
            media: [
                {
                    position: 1,
                    tracks: [
                        { id: 'mb-trk-1', position: 1, title: 'Only Shallow', length: 257000 },
                        { id: 'mb-trk-2', position: 2, title: 'Loomer', length: 158000 },
                    ],
                },
            ],
        }

        jest.spyOn(musicBrainzClient, 'getReleaseByReleaseGroup').mockResolvedValue(mbRelease)
        jest.spyOn(prisma.mediaExternalId, 'findMany').mockResolvedValue([])

        const res = await musicBrainzSearchService.fetchAlbumTracks('my bloody valentine', 'Loveless', undefined, 'rg-loveless-456')

        expect(res.provider).toBe('musicbrainz')
        expect(res.album.sourceId).toBe('rg-loveless-456')
        expect(res.album.externalIds).toEqual(expect.arrayContaining([{ provider: 'musicbrainz', id: 'rg-loveless-456' }]))
        expect(res.tracks).toHaveLength(2)
        expect(res.tracks[0].title).toBe('Only Shallow')
        expect(res.tracks[0].details).toMatchObject({
            durationSec: 257,
        })
    })

    it('T1: getReleaseByReleaseGroup picks the earliest official release', async () => {
        const mockReleasesData = {
            releases: [
                { id: 'rel-bootleg', status: 'Bootleg', date: '1990-01-01' },
                { id: 'rel-late', status: 'Official', date: '2008-05-01' },
                { id: 'rel-early', status: 'Official', date: '1991-11-04' },
            ],
        }

        const mockReleaseDetail = {
            id: 'rel-early',
            title: 'Loveless',
            date: '1991-11-04',
            'artist-credit': [{ name: 'my bloody valentine' }],
            media: [
                {
                    position: 1,
                    tracks: [{ id: 'trk-1', position: 1, title: 'Only Shallow' }],
                },
            ],
        }

        jest.spyOn(musicBrainzClient, 'fetchJson').mockResolvedValue(mockReleasesData)
        jest.spyOn(musicBrainzClient, 'getRelease').mockResolvedValue(mockReleaseDetail)

        const chosen = await musicBrainzClient.getReleaseByReleaseGroup('rg-pick-early')
        expect(musicBrainzClient.getRelease).toHaveBeenCalledWith('rel-early')
        expect(chosen?.id).toBe('rel-early')
    })

    it('throws 503 AppError when MusicBrainz fails upstream and no tracks were retrieved', async () => {
        jest.spyOn(musicBrainzClient, 'getReleaseByReleaseGroup').mockRejectedValue(new Error('503 Service Unavailable'))
        jest.spyOn(musicBrainzClient, 'getRelease').mockRejectedValue(new Error('503 Service Unavailable'))
        jest.spyOn(musicBrainzClient, 'searchRelease').mockRejectedValue(new Error('503 Service Unavailable'))

        await expect(
            musicBrainzSearchService.fetchAlbumTracks('my bloody valentine', 'Loveless', 'mbid-1', 'rg-1')
        ).rejects.toMatchObject({
            status: 503,
            message: 'MusicBrainz is unavailable',
        })
    })
})
