import { useState, useMemo, useCallback } from "react"
import { useInRouterContext, useSearchParams } from "react-router-dom"
import { type SortCriterion, type SortField } from "@/types/sort"

interface FilterableField<T> {
  field: (item: T) => string | string[] | null | undefined // Value(s) to filter by; arrays match if ANY value is active
  id: string
}

interface UseDataFilterProps<T> {
  data: T[]
  initialSorts?: SortCriterion[]
  searchFields: (keyof T | string)[] // Fields to search (e.g. "media.title")
  filterableFields?: FilterableField<T>[]
  getSortValue?: (item: T, field: SortField) => string | number | Date | null | undefined
  /** When true and rendered inside a React Router context, syncs search query and active filters to URL search params. */
  syncUrl?: boolean
}

interface FilterParamState {
  searchQuery: string
  setSearchQuery: (q: string) => void
  activeFilters: Record<string, string[]>
  toggleFilter: (filterId: string, value: string) => void
  clearFilter: (filterId: string) => void
  clearFilters: () => void
}

function useLocalFilterState(): FilterParamState {
  const [searchQuery, setSearchQuery] = useState("")
  // Stores active filters: { "mediaType": ["Book", "Movie"], "status": ["completed"] }
  const [activeFilters, setActiveFilters] = useState<Record<string, string[]>>({})

  const toggleFilter = useCallback((filterId: string, value: string) => {
    setActiveFilters(prev => {
      const current = prev[filterId] || []
      const updated = current.includes(value) ? current.filter(v => v !== value) : [...current, value]
      return { ...prev, [filterId]: updated }
    })
  }, [])

  const clearFilter = useCallback((filterId: string) => {
    setActiveFilters(prev => {
      const next = { ...prev }
      delete next[filterId]
      return next
    })
  }, [])

  const clearFilters = useCallback(() => {
    setSearchQuery("")
    setActiveFilters({})
  }, [])

  return { searchQuery, setSearchQuery, activeFilters, toggleFilter, clearFilter, clearFilters }
}

function useUrlFilterState<T>(filterableFields: FilterableField<T>[]): FilterParamState {
  const [searchParams, setSearchParams] = useSearchParams()

  const searchQuery = searchParams.get("q") ?? ""

  const activeFilters = useMemo(() => {
    const out: Record<string, string[]> = {}
    for (const f of filterableFields) {
      const values = searchParams.getAll(f.id)
      if (values.length > 0) out[f.id] = values
    }
    return out
  }, [searchParams, filterableFields])

  const setSearchQuery = useCallback((q: string) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      if (q) next.set("q", q)
      else next.delete("q")
      return next
    }, { replace: true })
  }, [setSearchParams])

  const toggleFilter = useCallback((filterId: string, value: string) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      const current = next.getAll(filterId)
      next.delete(filterId)
      const updated = current.includes(value) ? current.filter(v => v !== value) : [...current, value]
      for (const v of updated) next.append(filterId, v)
      return next
    }, { replace: false })
  }, [setSearchParams])

  // Delete all values for one filter in a single search-params update so multi-value clears do not overwrite each other.
  const clearFilter = useCallback((filterId: string) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.delete(filterId)
      return next
    }, { replace: false })
  }, [setSearchParams])

  const clearFilters = useCallback(() => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.delete("q")
      for (const f of filterableFields) next.delete(f.id)
      return next
    }, { replace: false })
  }, [setSearchParams, filterableFields])

  return { searchQuery, setSearchQuery, activeFilters, toggleFilter, clearFilter, clearFilters }
}

const EMPTY_FILTERS: FilterableField<unknown>[] = []

export function useDataFilter<T>({
  data,
  initialSorts = [],
  searchFields,
  filterableFields = EMPTY_FILTERS,
  getSortValue,
  syncUrl = false,
}: UseDataFilterProps<T>) {
  const inRouter = useInRouterContext()
  // Latch on mount so the hook branch stays invariant even if syncUrl changes across renders.
  const [urlSyncEnabled] = useState(() => syncUrl && inRouter)
  const { searchQuery, setSearchQuery, activeFilters, toggleFilter, clearFilter, clearFilters } =
    urlSyncEnabled
      // eslint-disable-next-line react-hooks/rules-of-hooks
      ? useUrlFilterState(filterableFields)
      // eslint-disable-next-line react-hooks/rules-of-hooks
      : useLocalFilterState()

  const [activeSorts, setActiveSorts] = useState<SortCriterion[]>(initialSorts)

  // Handlers
  const addSort = (field: SortField) => {
    if (activeSorts.find((s) => s.field === field)) return
    setActiveSorts([{ id: crypto.randomUUID(), field, direction: "asc" }, ...activeSorts])
  }

  const replaceSorts = (sorts: SortCriterion[]) => setActiveSorts(sorts)

  const removeSort = (id: string) => setActiveSorts(prev => prev.filter(s => s.id !== id))

  const toggleSortDirection = (id: string) => {
    setActiveSorts(prev => prev.map(s => s.id === id ? { ...s, direction: s.direction === "asc" ? "desc" : "asc" } : s))
  }

  const clearSorts = () => setActiveSorts([])

  const clearAll = () => {
    clearFilters()
    setActiveSorts([])
  }

  // Processing
  const processedData = useMemo(() => {
    let result = [...data]

    // Search
    if (searchQuery) {
      const lowerQ = searchQuery.toLowerCase()
      result = result.filter(item => {
        // Simple nested property accessor
        return searchFields.some(path => { // path ex: "media.title"
          const val = path.toString().split('.') // Becomes: ["media", "title"]
            .reduce<unknown>((obj, key) => (obj as Record<string, unknown>)?.[key], item)
          return String(val ?? "").toLowerCase().includes(lowerQ)
        })
      })
    }

    // Filters
    Object.entries(activeFilters).forEach(([filterId, activeValues]) => {
      if (activeValues.length === 0) return
      const filterDef = filterableFields.find(f => f.id === filterId)
      if (filterDef) {
        result = result.filter(item => {
          const v = filterDef.field(item)
          if (v === null || v === undefined) return false
          return Array.isArray(v) ? v.some(x => activeValues.includes(x)) : activeValues.includes(v)
        })
      }
    })

    // Sort
    if (activeSorts.length > 0 && getSortValue) {
      result.sort((a, b) => {
        for (const sort of activeSorts) {
          const valA = getSortValue(a, sort.field)
          const valB = getSortValue(b, sort.field)

          if (valA === valB) continue
          if (valA === null || valA === undefined) return 1
          if (valB === null || valB === undefined) return -1

          let comparison = 0
          if (typeof valA === 'string' && typeof valB === 'string') {
            comparison = valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' })
          } else if (valA < valB) {
            comparison = -1
          } else if (valA > valB) {
            comparison = 1
          }

          if (comparison !== 0) {
            return sort.direction === "asc" ? comparison : -comparison
          }
        }
        return 0
      })
    }

    return result
  }, [data, searchQuery, activeFilters, activeSorts, searchFields, filterableFields, getSortValue])

  return {
    processedData,
    searchQuery, setSearchQuery,
    activeSorts, addSort, replaceSorts, removeSort, toggleSortDirection, clearSorts,
    activeFilters, toggleFilter, clearFilter,
    clearAll
  }
}
