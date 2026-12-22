import type { GameResult, GameSearchFilters, MovieResult, AnimeKind, AnimeResult, AnimeSearchFilters, BookResult, BookSearchFilters, MusicResult, MusicTrackResult, TvResult, TvSeasonResult, BoardGameResult } from "@/types/search";
import { apiFetch } from "./clientWrapper";

export function searchBooks(params: string, page: number = 1, filters: BookSearchFilters = {}, signal?: AbortSignal): 
    Promise<{ results: BookResult[], nextStartIndex: number | null }> 
{
    const qs = new URLSearchParams({ q: params, page: String(page) })
    for (const [key, value] of Object.entries(filters)) {
        if (value === undefined || value === null || value === "") continue
        qs.set(key, String(value))
    }
    return apiFetch(`/search/books?${qs.toString()}`, {
        method: "GET",
        signal,
    })
}

export function searchAlbums(params: string, page: number = 1, signal?: AbortSignal): 
    Promise<{ results: MusicResult[], nextStartIndex: number | null }> 
{
    return apiFetch(`/search/music/albums?q=${encodeURIComponent(params)}&page=${page}`, {
        method: "GET",
        signal,
    })
}

export function searchTracks(params: string, page: number = 1, signal?: AbortSignal): 
    Promise<{ results: MusicResult[], nextStartIndex: number | null }> 
{
    return apiFetch(`/search/music/tracks?q=${encodeURIComponent(params)}&page=${page}`, {
        method: "GET",
        signal,
    })
}

export function searchAnime(params: string, page: number = 1, filters: AnimeSearchFilters = {}, kind: AnimeKind = "anime", signal?: AbortSignal):
    Promise<{ results: AnimeResult[], nextStartIndex: number | null }>
{
    const qs = new URLSearchParams({ q: params, page: String(page) })
    for (const [key, value] of Object.entries(filters)) {
        if (value === undefined || value === null || value === "") continue
        qs.set(key, String(value))
    }
    return apiFetch(`/search/${kind}?${qs.toString()}`, {
        method: "GET",
        signal,
    })
}

export function searchManga(params: string, page: number = 1, filters: AnimeSearchFilters = {}, signal?: AbortSignal):
    Promise<{ results: AnimeResult[], nextStartIndex: number | null }>
{
    return searchAnime(params, page, filters, "manga", signal)
}

export function searchMovies(params: string, page: number = 1, filters: { year?: number } = {}, signal?: AbortSignal):
    Promise<{ results: MovieResult[], nextStartIndex: number | null }>
{
    const qs = new URLSearchParams({ q: params, page: String(page) })
    if (filters.year !== undefined) qs.set("year", String(filters.year))
    return apiFetch(`/search/movies?${qs.toString()}`, {
        method: "GET",
        signal,
    })
}

export function searchGames(params: string, page: number = 1, filters: GameSearchFilters = {}, signal?: AbortSignal):
    Promise<{ results: GameResult[], nextStartIndex: number | null }>
{
    const qs = new URLSearchParams({ q: params, page: String(page) })
    if (filters.platform) qs.set("platform", filters.platform)
    if (filters.sort && filters.sort !== "relevance") qs.set("sort", filters.sort)
    return apiFetch(`/search/games?${qs.toString()}`, {
        method: "GET",
        signal,
    })
}

export function searchTv(params: string, page: number = 1, filters: { year?: number } = {}, signal?: AbortSignal):
    Promise<{ results: TvResult[], nextStartIndex: number | null }>
{
    const qs = new URLSearchParams({ q: params, page: String(page) })
    if (filters.year !== undefined) qs.set("year", String(filters.year))
    return apiFetch(`/search/tv?${qs.toString()}`, {
        method: "GET",
        signal,
    })
}

export function getTvSeasons(tmdbId: number):
    Promise<{ show: TvResult, seasons: TvSeasonResult[] }>
{
    return apiFetch(`/search/tv/${tmdbId}/seasons`, {
        method: "GET"
    })
}

export function getAlbumTracks(params: { artist?: string; album?: string; mbid?: string; releaseGroupId?: string }):
    Promise<{ album: MusicResult; tracks: MusicTrackResult[]; provider: "musicbrainz" | null }>
{
    const qs = new URLSearchParams()
    if (params.artist) qs.set("artist", params.artist)
    if (params.album) qs.set("album", params.album)
    if (params.mbid) qs.set("mbid", params.mbid)
    if (params.releaseGroupId) qs.set("releaseGroupId", params.releaseGroupId)
    return apiFetch(`/search/music/albums/tracks?${qs.toString()}`, {
        method: "GET"
    })
}

export function searchBoardGames(params: string, page: number = 1, signal?: AbortSignal):
    Promise<{ results: BoardGameResult[], nextStartIndex: number | null }>
{
    const qs = new URLSearchParams({ q: params, page: String(page) })
    return apiFetch(`/search/boardgames?${qs.toString()}`, {
        method: "GET",
        signal,
    })
}
