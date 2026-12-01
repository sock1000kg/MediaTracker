import { queryOptions, type QueryClient } from "@tanstack/react-query"
import { fetchLetters, fetchLetterSummary } from "@/api/letters"
import { fetchLogsQueryOptions } from "@/queryOptions/fetchLogsQueryOptions"
import { collectionBaseKey } from "@/queryOptions/collectionQueryOptions"

/** Key shared by the letters list and its summary: invalidate it to refetch both. */
export const lettersBaseKey = ["letters"] as const

export const lettersQueryOptions = () => queryOptions({ queryKey: lettersBaseKey, queryFn: fetchLetters })

export const letterSummaryQueryOptions = () => queryOptions({ queryKey: [...lettersBaseKey, "summary"], queryFn: fetchLetterSummary })

/** After sealing, opening, tearing up or logging again: letters, their summary and the logs' chips. */
export function invalidateLetters(queryClient: QueryClient) {
  queryClient.invalidateQueries({ queryKey: lettersBaseKey })
  // The logs query doesn't refetch on mount, so it has to be refetched even while unused
  queryClient.refetchQueries({ queryKey: fetchLogsQueryOptions().queryKey })
  queryClient.invalidateQueries({ queryKey: collectionBaseKey })
}
