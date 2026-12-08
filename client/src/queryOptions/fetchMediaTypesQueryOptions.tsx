import { fetchMediaTypes } from "@/api/mediaType"
import type { MediaType } from "@/types/mainTypes"
import { refetchIfInvalidated } from "./refetchIfInvalidated"
import type { UseQueryOptions } from "@tanstack/react-query"

export const fetchMediaTypesQueryOptions = (): UseQueryOptions<MediaType[], Error> => ({
    queryKey: ["mediaTypes"],
    queryFn: fetchMediaTypes,
    refetchOnMount: refetchIfInvalidated,
})