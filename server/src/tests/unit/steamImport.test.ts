import { mapSteamGameToImportItem } from '@/services/imports/steamImportService.js'

describe('mapSteamGameToImportItem', () => {
    it('populates entry.playtimeMinutes when playtime_forever > 0', () => {
        const item = mapSteamGameToImportItem(
            {
                appid: 620,
                name: 'Portal 2',
                playtime_forever: 123.6,
                rtime_last_played: 1_700_000_000,
            },
            false
        )
        expect(item).not.toBeNull()
        expect(item?.logData.status).toBe('in progress')
        expect(item?.entry?.playtimeMinutes).toBe(124)
        expect(item?.entry?.startedAt).toBeInstanceOf(Date)
    })

    it('creates entry with playtimeMinutes even when rtime_last_played is missing', () => {
        const item = mapSteamGameToImportItem(
            {
                appid: 400,
                name: 'Portal',
                playtime_forever: 45,
                rtime_last_played: 0,
            },
            false
        )
        expect(item).not.toBeNull()
        expect(item?.entry).toEqual({ playtimeMinutes: 45 })
    })

    it('omits entry when playtime_forever is 0 and includeUnplayed is true', () => {
        const item = mapSteamGameToImportItem(
            {
                appid: 730,
                name: 'Unplayed Game',
                playtime_forever: 0,
                rtime_last_played: 0,
            },
            true
        )
        expect(item).not.toBeNull()
        expect(item?.logData.status).toBe('wishlist')
        expect(item?.entry).toBeNull()
    })

    it('skips unplayed games when includeUnplayed is false', () => {
        const item = mapSteamGameToImportItem(
            {
                appid: 730,
                name: 'Unplayed Game',
                playtime_forever: 0,
            },
            false
        )
        expect(item).toBeNull()
    })
})
