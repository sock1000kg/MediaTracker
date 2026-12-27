import { useState, useMemo, useCallback } from "react"
import { useInRouterContext, useSearchParams } from "react-router-dom"
import { type SortCriterion, type SortField } from "@/types/sort"

interface FilterableField<T> {
  field: (item: T) => string | string[] | null | undefined // Value(s) to filter by; arrays match if ANY value is active
  id: string
}

export type SearchField<T> =
  | keyof T
  | string
  | ((item: T) => string | readonly (string | null | undefined)[] | null | undefined)

interface UseDataFilterProps<T> {
  data: T[]
  initialSorts?: SortCriterion[]
  searchFields: SearchField<T>[] // Fields or extractors to search (e.g. "media.title")
  filterableFields?: FilterableField<T>[]
  getSortValue?: (item: T, field: SortField) => string | number | Date | null | undefined
  /** When true and rendered inside a React Router context, syncs search query and active filters to URL search params. */
  syncUrl?: boolean
}

const VALID_SORT_FIELDS = new Set<SortField>([
  "title",
  "creator",
  "rating",
  "status",
  "date",
  "pageCount",
  "categories",
])

export function parseUrlSorts(params: URLSearchParams): {
  sorts: SortCriterion[]
  hasExplicitSort: boolean
} {
  if (!params.has("sort")) return { sorts: [], hasExplicitSort: false }
  const raw = params.getAll("sort")
  if (raw.includes("none")) return { sorts: [], hasExplicitSort: true }

  const seen = new Set<SortField>()
  const sorts: SortCriterion[] = []
  for (const entry of raw) {
    const [fieldRaw, dirRaw] = entry.split(":")
    const field = fieldRaw as SortField
    if (!VALID_SORT_FIELDS.has(field)) continue
    if (dirRaw !== "asc" && dirRaw !== "desc") continue
    if (seen.has(field)) continue
    seen.add(field)
    sorts.push({ id: field, field, direction: dirRaw })
  }
  return { sorts, hasExplicitSort: true }
}

export function writeUrlSorts(
  next: URLSearchParams,
  sorts: SortCriterion[],
  markExplicitEmpty = false,
): void {
  next.delete("sort")
  if (sorts.length === 0) {
    if (markExplicitEmpty) next.set("sort", "none")
    return
  }
  for (const s of sorts) {
    next.append("sort", `${s.field}:${s.direction}`)
  }
}

interface FilterParamState {
  searchQuery: string
  setSearchQuery: (q: string) => void
  activeFilters: Record<string, string[]>
  toggleFilter: (filterId: string, value: string) => void
  clearFilter: (filterId: string) => void
  activeSorts: SortCriterion[]
  hasExplicitSort: boolean
  addSort: (field: SortField) => void
  replaceSorts: (sorts: SortCriterion[]) => void
  removeSort: (id: string) => void
  toggleSortDirection: (id: string) => void
  clearSorts: () => void
  clearAll: () => void
}

function useLocalFilterState(initialSorts: SortCriterion[]): FilterParamState {
  const [searchQuery, setSearchQuery] = useState("")
  // Stores active filters: { "mediaType": ["Book", "Movie"], "status": ["completed"] }
  const [activeFilters, setActiveFilters] = useState<Record<string, string[]>>({})
  const [activeSorts, setActiveSorts] = useState<SortCriterion[]>(initialSorts)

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

  const addSort = useCallback((field: SortField) => {
    setActiveSorts(prev => {
      if (prev.some(s => s.field === field)) return prev
      return [{ id: crypto.randomUUID(), field, direction: "asc" }, ...prev]
    })
  }, [])

  const replaceSorts = useCallback((sorts: SortCriterion[]) => setActiveSorts(sorts), [])

  const removeSort = useCallback((id: string) => {
    setActiveSorts(prev => prev.filter(s => s.id !== id))
  }, [])

  const toggleSortDirection = useCallback((id: string) => {
    setActiveSorts(prev => prev.map(s => s.id === id ? { ...s, direction: s.direction === "asc" ? "desc" : "asc" } : s))
  }, [])

  const clearSorts = useCallback(() => setActiveSorts([]), [])

  const clearAll = useCallback(() => {
    setSearchQuery("")
    setActiveFilters({})
    setActiveSorts([])
  }, [])

  return {
    searchQuery, setSearchQuery,
    activeFilters, toggleFilter, clearFilter,
    activeSorts, hasExplicitSort: false,
    addSort, replaceSorts, removeSort, toggleSortDirection, clearSorts,
    clearAll,
  }
}

function useUrlFilterState<T>(
  filterableFields: FilterableField<T>[],
  initialSorts: SortCriterion[],
): FilterParamState {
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

  const { sorts: parsedSorts, hasExplicitSort } = useMemo(
    () => parseUrlSorts(searchParams),
    [searchParams],
  )
  const activeSorts = hasExplicitSort ? parsedSorts : initialSorts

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

  const updateUrlSorts = useCallback(
    (
      updater: (base: SortCriterion[]) => SortCriterion[],
      options: { replace?: boolean; markExplicitEmpty?: boolean } = {},
    ) => {
      setSearchParams(prev => {
        const { sorts: current, hasExplicitSort: explicit } = parseUrlSorts(prev)
        const base = explicit ? current : initialSorts
        const updated = updater(base)
        if (updated === base) return prev
        const next = new URLSearchParams(prev)
        writeUrlSorts(next, updated, options.markExplicitEmpty ?? false)
        return next
      }, { replace: options.replace ?? false })
    },
    [setSearchParams, initialSorts],
  )

  const addSort = useCallback((field: SortField) => {
    updateUrlSorts(base =>
      base.some(s => s.field === field)
        ? base
        : [{ id: field, field, direction: "asc" }, ...base]
    )
  }, [updateUrlSorts])

  const replaceSorts = useCallback((sorts: SortCriterion[]) => {
    updateUrlSorts(() => sorts, { replace: true, markExplicitEmpty: sorts.length === 0 })
  }, [updateUrlSorts])

  const removeSort = useCallback((id: string) => {
    updateUrlSorts(
      base => base.filter(s => s.id !== id && s.field !== id),
      { markExplicitEmpty: true },
    )
  }, [updateUrlSorts])

  const toggleSortDirection = useCallback((id: string) => {
    updateUrlSorts(base =>
      base.map(s =>
        s.id === id || s.field === id
          ? { ...s, direction: s.direction === "asc" ? "desc" : "asc" }
          : s
      )
    )
  }, [updateUrlSorts])

  const clearSorts = useCallback(() => {
    updateUrlSorts(() => [], { markExplicitEmpty: true })
  }, [updateUrlSorts])

  const clearAll = useCallback(() => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.delete("q")
      for (const f of filterableFields) next.delete(f.id)
      writeUrlSorts(next, [], true)
      return next
    }, { replace: false })
  }, [setSearchParams, filterableFields])

  return {
    searchQuery, setSearchQuery,
    activeFilters, toggleFilter, clearFilter,
    activeSorts, hasExplicitSort,
    addSort, replaceSorts, removeSort, toggleSortDirection, clearSorts,
    clearAll,
  }
}

const EMPTY_FILTERS: FilterableField<unknown>[] = []
const EMPTY_SORTS: SortCriterion[] = []

export function useDataFilter<T>({
  data,
  initialSorts = EMPTY_SORTS,
  searchFields,
  filterableFields = EMPTY_FILTERS,
  getSortValue,
  syncUrl = false,
}: UseDataFilterProps<T>) {
  const inRouter = useInRouterContext()
  // Latch on mount so the hook branch stays invariant even if syncUrl changes across renders.
  const [urlSyncEnabled] = useState(() => syncUrl && inRouter)
  const {
    searchQuery, setSearchQuery,
    activeFilters, toggleFilter, clearFilter,
    activeSorts, hasExplicitSort,
    addSort, replaceSorts, removeSort, toggleSortDirection, clearSorts,
    clearAll,
  } = urlSyncEnabled
    // eslint-disable-next-line react-hooks/rules-of-hooks
    ? useUrlFilterState(filterableFields, initialSorts)
    // eslint-disable-next-line react-hooks/rules-of-hooks
    : useLocalFilterState(initialSorts)

  // Processing
  const processedData = useMemo(() => {
    let result = [...data]

    // Search
    if (searchQuery) {
      const lowerQ = searchQuery.toLowerCase()
      result = result.filter(item => {
        return searchFields.some(field => {
          if (typeof field === "function") {
            const val = field(item)
            if (Array.isArray(val)) {
              return val.some(v => typeof v === "string" && v.toLowerCase().includes(lowerQ))
            }
            return String(val ?? "").toLowerCase().includes(lowerQ)
          }
          // Simple nested property accessor (ex: "media.title")
          const val = field.toString().split('.') // Becomes: ["media", "title"]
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
    activeSorts, hasExplicitSort, addSort, replaceSorts, removeSort, toggleSortDirection, clearSorts,
    activeFilters, toggleFilter, clearFilter,
    clearAll
  }
}
