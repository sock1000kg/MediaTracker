import { queryOptions } from "@tanstack/react-query"
import { getTvSeasons } from "@/api/search"

export const fetchTvSeasonsQueryOptions = (tmdbId: number) =>
  queryOptions({ queryKey: ["tvSeasons", tmdbId], queryFn: () => getTvSeasons(tmdbId) })
