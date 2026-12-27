import { queryOptions } from "@tanstack/react-query"
import { fetchRecentActivity } from "@/api/activity"

export const fetchRecentActivityQueryOptions = () =>
  queryOptions({
    queryKey: ["activity", "recent"] as const,
    queryFn: fetchRecentActivity,
    staleTime: 5 * 60 * 1000,
  })
