import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { JobInfo } from "@/types/jobs"
import { fetchJobs } from "@/api/jobs"
import {
  isCompletingParent,
  stopChildCompletionWatch,
  watchChildCompletion,
} from "./childCompletionWatcher"

vi.mock("@/api/jobs", () => ({
  fetchJobs: vi.fn(),
}))

const mockedFetchJobs = vi.mocked(fetchJobs)

const makeJob = (
  status: JobInfo["status"],
  overrides: Partial<JobInfo> = {},
): JobInfo => ({
  id: "job-1",
  name: "children.complete",
  status,
  progress: status === "completed" ? 100 : status === "active" ? 50 : 0,
  result: null,
  error: null,
  createdAt: new Date().toISOString(),
  finishedAt: status === "completed" || status === "failed" ? new Date().toISOString() : null,
  ...overrides,
})

describe("isCompletingParent", () => {
  it("returns true for show and album transitioning to completed", () => {
    expect(isCompletingParent({ subtype: "show" }, "completed")).toBe(true)
    expect(isCompletingParent({ subtype: "album" }, "completed", "in progress")).toBe(true)
    expect(isCompletingParent({ subtype: "SHOW" }, " Completed ", "wishlist")).toBe(true)
    expect(isCompletingParent({ details: { subtype: "album" } }, "completed", null)).toBe(true)
  })

  it("returns false for non-parent subtypes, non-completed statuses, or already-completed parents", () => {
    expect(isCompletingParent({ subtype: null }, "completed")).toBe(false)
    expect(isCompletingParent({ subtype: "season" }, "completed")).toBe(false)
    expect(isCompletingParent({ subtype: "track" }, "completed")).toBe(false)
    expect(isCompletingParent({ details: { subtype: "movie" } }, "completed")).toBe(false)
    expect(isCompletingParent({ subtype: "show" }, "in progress")).toBe(false)
    expect(isCompletingParent({ subtype: "album" }, "wishlist")).toBe(false)
    expect(isCompletingParent({ subtype: "show" }, "completed", "completed")).toBe(false)
    expect(isCompletingParent({ subtype: "album" }, "completed", " Completed ")).toBe(false)
  })
})

describe("watchChildCompletion", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mockedFetchJobs.mockReset()
  })

  afterEach(() => {
    stopChildCompletionWatch()
    vi.useRealTimers()
  })

  it("polls through queued -> active -> completed, calls onDone once, and stops polling", async () => {
    const onDone = vi.fn()
    mockedFetchJobs
      .mockResolvedValueOnce([makeJob("queued")])
      .mockResolvedValueOnce([makeJob("active")])
      .mockResolvedValueOnce([makeJob("completed")])

    watchChildCompletion(onDone, { intervalMs: 100, maxAttempts: 10 })

    expect(mockedFetchJobs).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(100)
    expect(mockedFetchJobs).toHaveBeenCalledTimes(1)
    expect(mockedFetchJobs).toHaveBeenLastCalledWith("children.complete", 1)
    expect(onDone).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(100)
    expect(mockedFetchJobs).toHaveBeenCalledTimes(2)
    expect(onDone).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(100)
    expect(mockedFetchJobs).toHaveBeenCalledTimes(3)
    expect(onDone).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(500)
    expect(mockedFetchJobs).toHaveBeenCalledTimes(3)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it("stops silently when fetchJobs rejects", async () => {
    const onDone = vi.fn()
    mockedFetchJobs.mockRejectedValueOnce(new Error("offline"))

    watchChildCompletion(onDone, { intervalMs: 100, maxAttempts: 5 })

    await vi.advanceTimersByTimeAsync(100)
    expect(mockedFetchJobs).toHaveBeenCalledTimes(1)
    expect(onDone).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(500)
    expect(mockedFetchJobs).toHaveBeenCalledTimes(1)
    expect(onDone).not.toHaveBeenCalled()
  })

  it("stops silently when fetchJobs returns an empty array", async () => {
    const onDone = vi.fn()
    mockedFetchJobs.mockResolvedValueOnce([])

    watchChildCompletion(onDone, { intervalMs: 100, maxAttempts: 5 })

    await vi.advanceTimersByTimeAsync(100)
    expect(mockedFetchJobs).toHaveBeenCalledTimes(1)
    expect(onDone).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(500)
    expect(mockedFetchJobs).toHaveBeenCalledTimes(1)
    expect(onDone).not.toHaveBeenCalled()
  })

  it("calls onDone once and stops when maxAttempts is reached", async () => {
    const onDone = vi.fn()
    mockedFetchJobs.mockResolvedValue([makeJob("active")])

    watchChildCompletion(onDone, { intervalMs: 100, maxAttempts: 3 })

    await vi.advanceTimersByTimeAsync(100)
    expect(onDone).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(100)
    expect(onDone).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(100)
    expect(onDone).toHaveBeenCalledTimes(1)
    expect(mockedFetchJobs).toHaveBeenCalledTimes(3)

    await vi.advanceTimersByTimeAsync(500)
    expect(mockedFetchJobs).toHaveBeenCalledTimes(3)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it("ignores a stale terminal job finished before watchChildCompletion started and waits for the new job", async () => {
    const onDone = vi.fn()
    const staleTimestamp = new Date(Date.now() - 3000).toISOString()
    const staleJob = makeJob("completed", {
      id: "job-old",
      createdAt: staleTimestamp,
      finishedAt: staleTimestamp,
    })

    watchChildCompletion(onDone, { intervalMs: 100, maxAttempts: 10 })

    const newJobQueued = makeJob("queued", { id: "job-new" })
    const newJobCompleted = makeJob("completed", {
      id: "job-new",
      createdAt: new Date().toISOString(),
      finishedAt: new Date().toISOString(),
    })

    mockedFetchJobs
      .mockResolvedValueOnce([staleJob])
      .mockResolvedValueOnce([newJobQueued])
      .mockResolvedValueOnce([newJobCompleted])

    await vi.advanceTimersByTimeAsync(100)
    expect(mockedFetchJobs).toHaveBeenCalledTimes(1)
    expect(onDone).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(100)
    expect(mockedFetchJobs).toHaveBeenCalledTimes(2)
    expect(onDone).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(100)
    expect(mockedFetchJobs).toHaveBeenCalledTimes(3)
    expect(onDone).toHaveBeenCalledTimes(1)
  })
})
