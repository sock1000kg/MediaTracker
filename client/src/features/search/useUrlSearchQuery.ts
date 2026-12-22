import { useCallback, useEffect, useState } from "react"
import { useInRouterContext, useSearchParams } from "react-router-dom"

interface UrlSearchQueryState {
  inputValue: string
  setInputValue: (value: string) => void
  query: string
  submitQuery: (next?: string) => void
}

function useLocalSearchQuery(): UrlSearchQueryState {
  const [inputValue, setInputValue] = useState("")
  const [query, setQuery] = useState("")

  const submitQuery = useCallback(
    (next?: string) => {
      const trimmed = (next ?? inputValue).trim()
      if (!trimmed) return
      setQuery(trimmed)
    },
    [inputValue]
  )

  return { inputValue, setInputValue, query, submitQuery }
}

function useRouterSearchQuery(): UrlSearchQueryState {
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get("q") ?? ""
  const [inputValue, setInputValue] = useState(query)

  useEffect(() => {
    setInputValue(query)
  }, [query])

  const submitQuery = useCallback(
    (next?: string) => {
      const trimmed = (next ?? inputValue).trim()
      if (!trimmed) return
      setSearchParams(
        (prev) => {
          if (prev.get("q") === trimmed) return prev
          const updated = new URLSearchParams(prev)
          updated.set("q", trimmed)
          return updated
        },
        { replace: false }
      )
    },
    [inputValue, setSearchParams]
  )

  return { inputValue, setInputValue, query, submitQuery }
}

/**
 * Syncs the submitted search query (`?q=...`) with URL search params when rendered inside
 * a React Router context, falling back to local component state otherwise.
 */
export function useUrlSearchQuery(): UrlSearchQueryState {
  const inRouter = useInRouterContext()
  // Latch on mount so the hook branch stays invariant across renders (matches useDataFilter).
  const [urlEnabled] = useState(() => inRouter)
  return urlEnabled
    // eslint-disable-next-line react-hooks/rules-of-hooks
    ? useRouterSearchQuery()
    // eslint-disable-next-line react-hooks/rules-of-hooks
    : useLocalSearchQuery()
}
