// @vitest-environment jsdom
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { renderHook, waitFor } from "@testing-library/react"
import { QueryClientProvider } from "@tanstack/react-query"
import { createTestQueryClient } from "@/test/render"
import { useProviderSearch } from "./useProviderSearch"
import type { MovieResult } from "@/types/search"

vi.mock("@/api/logs", () => ({
  fetchLogs: vi.fn().mockResolvedValue([]),
}))

describe("useProviderSearch", () => {
  it("forwards AbortSignal from TanStack Query to fetchPage", async () => {
    const fetchPage = vi.fn<(_page: number, _signal?: AbortSignal) => Promise<{ results: MovieResult[]; nextStartIndex: null }>>()
    fetchPage.mockResolvedValue({
      results: [],
      nextStartIndex: null,
    })

    const queryClient = createTestQueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )

    renderHook(
      () =>
        useProviderSearch<MovieResult>({
          queryKey: ["searchMovies", "dune", ""],
          query: "dune",
          fetchPage,
          hideLogged: false,
        }),
      { wrapper }
    )

    await waitFor(() => {
      expect(fetchPage).toHaveBeenCalledTimes(1)
    })

    const [page, signal] = fetchPage.mock.calls[0]
    expect(page).toBe(1)
    expect(signal).toBeInstanceOf(AbortSignal)
  })
})
