// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { act, renderHook } from "@testing-library/react"
import { MemoryRouter, useLocation } from "react-router-dom"
import type { ReactNode } from "react"
import { useDataFilter } from "./useDataFilter"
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
})
