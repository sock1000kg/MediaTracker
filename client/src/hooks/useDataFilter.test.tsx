// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { MemoryRouter, useLocation } from "react-router-dom"
import type { ReactNode } from "react"
import { parseUrlSorts, useDataFilter, writeUrlSorts, type SearchField } from "./useDataFilter"
import type { SortCriterion } from "@/types/sort"

interface SampleItem {
  id: string
  title: string
  category: string
  type: string
}

const SAMPLE_DATA: SampleItem[] = [
  { id: "1", title: "Alpha", category: "sci-fi", type: "book" },
  { id: "2", title: "Beta", category: "fantasy", type: "movie" },
  { id: "3", title: "Gamma", category: "mystery", type: "book" },
  { id: "4", title: "Delta", category: "drama", type: "anime" },
]

const FILTER_FIELDS = [
  { id: "category", field: (item: SampleItem) => item.category },
  { id: "type", field: (item: SampleItem) => item.type },
]

const SEARCH_FIELDS = ["title"]

function makeWrapper(initialEntry: string) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <MemoryRouter initialEntries={[initialEntry]}>{children}</MemoryRouter>
  }
}

describe("useDataFilter", () => {
  it("clears all selected values for a filter atomically with syncUrl enabled while keeping other params", () => {
    const wrapper = makeWrapper("/logs?category=sci-fi&category=fantasy&category=mystery&type=book&q=a")
    const { result } = renderHook(
      () => {
        const filter = useDataFilter({
          data: SAMPLE_DATA,
          searchFields: SEARCH_FIELDS,
          filterableFields: FILTER_FIELDS,
          syncUrl: true,
        })
        const location = useLocation()
        return { filter, location }
      },
      { wrapper }
    )

    expect(result.current.filter.activeFilters).toEqual({
      category: ["sci-fi", "fantasy", "mystery"],
      type: ["book"],
    })

    act(() => {
      result.current.filter.clearFilter("category")
    })

    expect(result.current.filter.activeFilters).toEqual({
      type: ["book"],
    })
    const params = new URLSearchParams(result.current.location.search)
    expect(params.getAll("category")).toEqual([])
    expect(params.getAll("type")).toEqual(["book"])
    expect(params.get("q")).toBe("a")
  })

  it("clears all selected values for a filter in local state without affecting other filters", () => {
    const { result } = renderHook(() =>
      useDataFilter({
        data: SAMPLE_DATA,
        searchFields: SEARCH_FIELDS,
        filterableFields: FILTER_FIELDS,
        syncUrl: false,
      })
    )

    act(() => {
      result.current.toggleFilter("category", "sci-fi")
      result.current.toggleFilter("category", "fantasy")
      result.current.toggleFilter("category", "mystery")
      result.current.toggleFilter("type", "book")
    })

    expect(result.current.activeFilters).toEqual({
      category: ["sci-fi", "fantasy", "mystery"],
      type: ["book"],
    })

    act(() => {
      result.current.clearFilter("category")
    })

    expect(result.current.activeFilters).toEqual({
      type: ["book"],
    })
  })

  it("clears all active sorts in a single call with clearSorts()", () => {
    const initialSorts: SortCriterion[] = [
      { id: "date", field: "date", direction: "desc" },
      { id: "title", field: "title", direction: "asc" },
    ]
    const { result } = renderHook(() =>
      useDataFilter({
        data: SAMPLE_DATA,
        initialSorts,
        searchFields: SEARCH_FIELDS,
        filterableFields: FILTER_FIELDS,
      })
    )

    expect(result.current.activeSorts).toHaveLength(2)

    act(() => {
      result.current.clearSorts()
    })

    expect(result.current.activeSorts).toEqual([])
  })

  it("persists addSort, toggleSortDirection, removeSort, and clearSorts to URL params and survives remount", () => {
    const initialSorts: SortCriterion[] = [
      { id: "date", field: "date", direction: "desc" },
    ]
    const wrapper = makeWrapper("/logs")
    const { result, unmount } = renderHook(
      () => {
        const filter = useDataFilter({
          data: SAMPLE_DATA,
          initialSorts,
          searchFields: SEARCH_FIELDS,
          filterableFields: FILTER_FIELDS,
          syncUrl: true,
        })
        const location = useLocation()
        return { filter, location }
      },
      { wrapper }
    )

    expect(result.current.filter.hasExplicitSort).toBe(false)
    expect(result.current.filter.activeSorts).toEqual(initialSorts)

    act(() => {
      result.current.filter.addSort("rating")
    })
    expect(new URLSearchParams(result.current.location.search).getAll("sort")).toEqual([
      "rating:asc",
      "date:desc",
    ])
    expect(result.current.filter.hasExplicitSort).toBe(true)

    act(() => {
      result.current.filter.toggleSortDirection("rating")
    })
    expect(new URLSearchParams(result.current.location.search).getAll("sort")).toEqual([
      "rating:desc",
      "date:desc",
    ])

    const persistedSearch = result.current.location.search
    unmount()

    const { result: remounted } = renderHook(
      () =>
        useDataFilter({
          data: SAMPLE_DATA,
          initialSorts,
          searchFields: SEARCH_FIELDS,
          filterableFields: FILTER_FIELDS,
          syncUrl: true,
        }),
      { wrapper: makeWrapper(`/logs${persistedSearch}`) }
    )
    expect(remounted.current.hasExplicitSort).toBe(true)
    expect(remounted.current.activeSorts).toEqual([
      { id: "rating", field: "rating", direction: "desc" },
      { id: "date", field: "date", direction: "desc" },
    ])

    const { result: live } = renderHook(
      () => {
        const filter = useDataFilter({
          data: SAMPLE_DATA,
          initialSorts,
          searchFields: SEARCH_FIELDS,
          filterableFields: FILTER_FIELDS,
          syncUrl: true,
        })
        const location = useLocation()
        return { filter, location }
      },
      { wrapper: makeWrapper(`/logs${persistedSearch}`) }
    )

    act(() => {
      live.current.filter.removeSort("rating")
    })
    expect(new URLSearchParams(live.current.location.search).getAll("sort")).toEqual(["date:desc"])

    act(() => {
      live.current.filter.removeSort("date")
    })
    expect(new URLSearchParams(live.current.location.search).getAll("sort")).toEqual(["none"])
    expect(live.current.filter.activeSorts).toEqual([])
    expect(live.current.filter.hasExplicitSort).toBe(true)
  })

  it("writes sort=none and sets hasExplicitSort=true on clearSorts() with syncUrl", () => {
    const wrapper = makeWrapper("/logs?sort=rating:desc&type=book")
    const { result } = renderHook(
      () => {
        const filter = useDataFilter({
          data: SAMPLE_DATA,
          searchFields: SEARCH_FIELDS,
          filterableFields: FILTER_FIELDS,
          syncUrl: true,
        })
        const location = useLocation()
        return { filter, location }
      },
      { wrapper }
    )

    act(() => {
      result.current.filter.clearSorts()
    })

    const params = new URLSearchParams(result.current.location.search)
    expect(params.getAll("sort")).toEqual(["none"])
    expect(params.getAll("type")).toEqual(["book"])
    expect(result.current.filter.activeSorts).toEqual([])
    expect(result.current.filter.hasExplicitSort).toBe(true)
  })

  it("ignores invalid sort query params and deduplicates valid ones", () => {
    const params = new URLSearchParams("sort=bogus:asc&sort=rating:sideways&sort=title:asc&sort=title:desc")
    expect(parseUrlSorts(params)).toEqual({
      sorts: [{ id: "title", field: "title", direction: "asc" }],
      hasExplicitSort: true,
    })

    const next = new URLSearchParams("type=book")
    writeUrlSorts(next, [], true)
    expect(next.toString()).toBe("type=book&sort=none")

    writeUrlSorts(next, [], false)
    expect(next.toString()).toBe("type=book")
  })

  it("keeps sort=none on clearAll() when initialSorts is non-empty", () => {
    const initialSorts: SortCriterion[] = [
      { id: "date", field: "date", direction: "desc" },
    ]
    const wrapper = makeWrapper("/logs?type=book&sort=none")
    const { result } = renderHook(
      () => {
        const filter = useDataFilter({
          data: SAMPLE_DATA,
          initialSorts,
          searchFields: SEARCH_FIELDS,
          filterableFields: FILTER_FIELDS,
          syncUrl: true,
        })
        const location = useLocation()
        return { filter, location }
      },
      { wrapper }
    )

    expect(result.current.filter.activeSorts).toEqual([])
    expect(result.current.filter.hasExplicitSort).toBe(true)

    act(() => {
      result.current.filter.clearAll()
    })

    const params = new URLSearchParams(result.current.location.search)
    expect(params.getAll("type")).toEqual([])
    expect(params.getAll("sort")).toEqual(["none"])
    expect(result.current.filter.activeSorts).toEqual([])
    expect(result.current.filter.hasExplicitSort).toBe(true)
  })

  it("matches dot-path fields and function extractors returning strings or string arrays", () => {
    interface RichItem {
      id: string
      media: {
        title: string
        originalTitle?: string | null
        altTitles?: Array<{ title: string }>
      }
      entries?: Array<{ name?: string | null }>
    }

    const richData: RichItem[] = [
      {
        id: "1",
        media: {
          title: "La Peste",
          originalTitle: "La Peste",
          altTitles: [{ title: "The Plague" }, { title: "Pest" }],
        },
        entries: [{ name: null }, { name: "Re-read in translation" }],
      },
      {
        id: "2",
        media: {
          title: "Parasite",
          originalTitle: "기생충",
          altTitles: [{ title: "Gisaengchung" }],
        },
        entries: [{ name: "Director's Cut" }],
      },
      {
        id: "3",
        media: {
          title: "Dune",
          originalTitle: null,
        },
      },
    ]

    const richSearchFields: SearchField<RichItem>[] = [
      "media.title",
      (item) => item.media.originalTitle,
      (item) => item.media.altTitles?.map((a) => a.title),
      (item) => item.entries?.map((e) => e.name),
    ]

    const { result } = renderHook(() =>
      useDataFilter({
        data: richData,
        searchFields: richSearchFields,
      })
    )

    // Matches array extractor case-insensitively
    act(() => {
      result.current.setSearchQuery("the plague")
    })
    expect(result.current.processedData.map((d) => d.id)).toEqual(["1"])

    // Matches entries[].name array extractor with null entries present
    act(() => {
      result.current.setSearchQuery("translation")
    })
    expect(result.current.processedData.map((d) => d.id)).toEqual(["1"])

    // Matches single-string extractor (originalTitle)
    act(() => {
      result.current.setSearchQuery("기생충")
    })
    expect(result.current.processedData.map((d) => d.id)).toEqual(["2"])

    // Matches dot-path field alongside extractors
    act(() => {
      result.current.setSearchQuery("dune")
    })
    expect(result.current.processedData.map((d) => d.id)).toEqual(["3"])
  })
})
