/** Keys for the provider search pages (their paged queries are built by useProviderSearch). */
export const searchQueryKeys = {
  movies: (query: string, year: string) => ["searchMovies", query, year] as const,
  tv: (query: string, year: string) => ["searchTv", query, year] as const,
  anime: (mode: string, query: string, type: string, sort: string) => ["searchAnime", mode, query, type, sort] as const,
  music: (mode: string, query: string) => ["searchMusic", mode, query] as const,
  books: (query: string, filters: unknown) => ["searchBooks", query, filters] as const,
}
