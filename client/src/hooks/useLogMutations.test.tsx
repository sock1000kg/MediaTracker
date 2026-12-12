// @vitest-environment jsdom
import type { ReactNode } from "react"
import { act } from "react"
import { describe, expect, it, vi, beforeEach } from "vitest"
import { renderHook } from "@testing-library/react"
import { QueryClientProvider, type QueryKey } from "@tanstack/react-query"
import { createTestQueryClient } from "@/test/render"
import {
  patchCachedLogCollectionIds,
  useCreateLogMutation,
  useCreateMediaAndLogMutation,
  useDeleteLogMutation,
  useEditLogMutation,
  useLiveLog,
  useReassignLogMutation,
} from "./useLogMutations"
import type { JournalSave } from "@/components/logs/LogJournalDialog"
import type { Log } from "@/types/mainTypes"
import type { MovieResult } from "@/types/search"
import * as logsApi from "@/api/logs"
import * as mediaApi from "@/api/media"

vi.mock("@/api/logs", () => ({
  createLog: vi.fn().mockResolvedValue({}),
  editLog: vi.fn().mockResolvedValue({}),
  deleteLog: vi.fn().mockResolvedValue({ message: "deleted" }),
  reassignLogMedia: vi.fn().mockResolvedValue({}),
  fetchLogs: vi.fn().mockResolvedValue([]),
}))
vi.mock("@/api/media", () => ({
  createMediaAndLog: vi.fn().mockResolvedValue({}),
  fetchMedias: vi.fn().mockResolvedValue([]),
}))

const makeLog = (over: Partial<Log> = {}): Log => ({
  id: "l1",
  status: "completed",
  rating: 70,
  notes: "",
  logged_at: "2026-01-01T00:00:00.000Z",
  entries: [],
  entryCount: 0,
  tags: [],
  collectionIds: [],
  media: {
    id: "m1",
    title: "The Outsider",
    mediaType: { name: "book" },
  } as Log["media"],
  ...over,
})

const makeMovie = (): MovieResult => ({
  source: "tmdb",
  mediaType: "movie",
  sourceId: "movie-2",
  title: "Heat",
  year: "1995",
  originalTitle: null,
  description: null,
  imageUrl: null,
})

const save = (): JournalSave => ({
  log: { rating: 90 },
  entries: { delete: ["e1"] },
})

function wrap(queryClient: ReturnType<typeof createTestQueryClient>) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}

const invalidatedKeys = (spy: { mock: { calls: unknown[][] } }): QueryKey[] =>
  spy.mock.calls.map((call) => (call[0] as { queryKey: QueryKey }).queryKey)

const CANONICAL_KEYS: QueryKey[] = [
  ["logs"],
  ["collections"],
  ["collection"],
  ["mediaChildren"],
  ["tags"],
  ["letters"],
]

describe("useLogMutations", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("useEditLogMutation saves the edit and invalidates every canonical cache plus extras", async () => {
    const queryClient = createTestQueryClient()
    const invalidate = vi.spyOn(queryClient, "invalidateQueries")
    const extra: QueryKey = ["albumTracks"]
    const { result } = renderHook(() => useEditLogMutation({ extraInvalidate: [extra] }), {
      wrapper: wrap(queryClient),
    })
    const log = makeLog()
    const journal = save()

    await act(async () => {
      await result.current.mutateAsync({ log, save: journal })
    })

    expect(logsApi.editLog).toHaveBeenCalledWith({ id: "l1", rating: 90 }, journal.entries)
    const keys = invalidatedKeys(invalidate)
    for (const key of [...CANONICAL_KEYS, extra]) expect(keys).toContainEqual(key)
  })

  it("useCreateLogMutation creates the log and invalidates the canonical caches", async () => {
    const queryClient = createTestQueryClient()
    const invalidate = vi.spyOn(queryClient, "invalidateQueries")
    const { result } = renderHook(() => useCreateLogMutation(), { wrapper: wrap(queryClient) })
    const log = makeLog()

    await act(async () => {
      await result.current.mutateAsync({ media: log.media, save: { log: { rating: 80 }, entry: null } })
    })

    expect(logsApi.createLog).toHaveBeenCalledWith({ media: log.media, rating: 80 }, null)
    const keys = invalidatedKeys(invalidate)
    for (const key of CANONICAL_KEYS) expect(keys).toContainEqual(key)
    expect(keys).not.toContainEqual(["medias"])
  })

  it("useDeleteLogMutation deletes the log and invalidates the canonical caches", async () => {
    const queryClient = createTestQueryClient()
    const invalidate = vi.spyOn(queryClient, "invalidateQueries")
    const { result } = renderHook(() => useDeleteLogMutation(), { wrapper: wrap(queryClient) })
    const log = makeLog()

    await act(async () => {
      await result.current.mutateAsync(log)
    })

    expect(logsApi.deleteLog).toHaveBeenCalledWith(log)
    const keys = invalidatedKeys(invalidate)
    for (const key of CANONICAL_KEYS) expect(keys).toContainEqual(key)
  })

  it("useCreateMediaAndLogMutation also invalidates medias", async () => {
    const queryClient = createTestQueryClient()
    const invalidate = vi.spyOn(queryClient, "invalidateQueries")
    const extra: QueryKey = ["albumTracks"]
    const { result } = renderHook(
      () => useCreateMediaAndLogMutation({ extraInvalidate: [extra] }),
      { wrapper: wrap(queryClient) }
    )
    const movie = makeMovie()

    await act(async () => {
      await result.current.mutateAsync({ media: movie, save: { log: { rating: 85 }, entry: null }, parent: null })
    })

    expect(mediaApi.createMediaAndLog).toHaveBeenCalledWith(movie, { rating: 85 }, undefined, null)
    const keys = invalidatedKeys(invalidate)
    for (const key of [...CANONICAL_KEYS, ["medias"], extra]) expect(keys).toContainEqual(key)
  })

  it("useReassignLogMutation reassigns, invalidates the canonical caches and reports the result", async () => {
    const queryClient = createTestQueryClient()
    const invalidate = vi.spyOn(queryClient, "invalidateQueries")
    const updated = makeLog({ id: "l1", notes: "moved" })
    vi.mocked(logsApi.reassignLogMedia).mockResolvedValue(updated)
    const onSuccess = vi.fn()
    const { result } = renderHook(() => useReassignLogMutation("l1", { onSuccess }), {
      wrapper: wrap(queryClient),
    })
    const movie = makeMovie()

    await act(async () => {
      await result.current.mutateAsync(movie)
    })

    expect(logsApi.reassignLogMedia).toHaveBeenCalledWith("l1", movie)
    expect(onSuccess).toHaveBeenCalledWith(updated)
    const keys = invalidatedKeys(invalidate)
    for (const key of CANONICAL_KEYS) expect(keys).toContainEqual(key)
  })

  it("useLiveLog reads the updated log from the logs cache without fetching", () => {
    const queryClient = createTestQueryClient()
    const snapshot = makeLog({ rating: 20 })
    const cached = makeLog({ rating: 95, notes: "fresh" })
    queryClient.setQueryData<Log[]>(["logs"], [cached])

    const { result } = renderHook(() => useLiveLog(snapshot), { wrapper: wrap(queryClient) })

    expect(result.current?.rating).toBe(95)
    expect(result.current?.notes).toBe("fresh")
    expect(logsApi.fetchLogs).not.toHaveBeenCalled()
  })

  it("useLiveLog falls back to the passed list, then the snapshot", () => {
    const queryClient = createTestQueryClient()
    const snapshot = makeLog({ notes: "snapshot" })
    const fallback = makeLog({ notes: "fallback" })

    const withFallback = renderHook(() => useLiveLog(snapshot, [fallback]), {
      wrapper: wrap(queryClient),
    })
    expect(withFallback.result.current?.notes).toBe("fallback")

    const withoutFallback = renderHook(() => useLiveLog(snapshot), { wrapper: wrap(queryClient) })
    expect(withoutFallback.result.current?.notes).toBe("snapshot")
    expect(withoutFallback.result.current?.id).toBe("l1")
    expect(logsApi.fetchLogs).not.toHaveBeenCalled()
  })

  it("patchCachedLogCollectionIds toggles a collection id and reports whether the log was cached", () => {
    const queryClient = createTestQueryClient()
    queryClient.setQueryData<Log[]>(["logs"], [makeLog({ collectionIds: ["c1"] })])

    expect(patchCachedLogCollectionIds(queryClient, "l1", "c2", false)).toBe(true)
    expect(queryClient.getQueryData<Log[]>(["logs"])?.[0].collectionIds).toEqual(["c1", "c2"])

    expect(patchCachedLogCollectionIds(queryClient, "l1", "c1", true)).toBe(true)
    expect(queryClient.getQueryData<Log[]>(["logs"])?.[0].collectionIds).toEqual(["c2"])

    expect(patchCachedLogCollectionIds(queryClient, "missing", "c3", false)).toBe(false)
  })
})
