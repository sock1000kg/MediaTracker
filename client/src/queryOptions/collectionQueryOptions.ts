import { queryOptions } from "@tanstack/react-query"
import { fetchCollection, fetchCollections } from "@/api/collections"

export const fetchCollectionsQueryOptions = () => queryOptions({ queryKey: ["collections"], queryFn: fetchCollections })

/** Key shared by every collection's detail: invalidate it to refetch them all. */
export const collectionBaseKey = ["collection"] as const

export const fetchCollectionQueryOptions = (id: string | null) =>
  queryOptions({
    queryKey: [...collectionBaseKey, id],
    queryFn: () => fetchCollection(id!),
    enabled: id != null,
  })
