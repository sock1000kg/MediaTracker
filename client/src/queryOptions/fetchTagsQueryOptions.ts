import { queryOptions } from "@tanstack/react-query"
import { fetchTags } from "@/api/tags"

export const fetchTagsQueryOptions = () => queryOptions({ queryKey: ["tags"], queryFn: fetchTags })
