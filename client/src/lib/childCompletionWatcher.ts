import { fetchJobs } from "@/api/jobs"
import { isTerminal } from "@/lib/jobs"

export function isCompletingParent(
  media: { subtype?: string | null; details?: unknown },
  nextStatus?: string | null,
  prevStatus?: string | null,
): boolean {
  const details = media.details
  const detailSubtype =
    details !== null && typeof details === "object" && "subtype" in details && typeof details.subtype === "string"
      ? details.subtype
      : null
  const sub = (media.subtype ?? detailSubtype)?.toLowerCase()

  return (
    (sub === "show" || sub === "album") &&
    nextStatus?.trim().toLowerCase() === "completed" &&
    prevStatus?.trim().toLowerCase() !== "completed"
  )
}

let activeTimer: ReturnType<typeof setTimeout> | null = null
let activeWatchId = 0

export function stopChildCompletionWatch(): void {
  activeWatchId += 1
  if (activeTimer !== null) {
    clearTimeout(activeTimer)
    activeTimer = null
  }
}

export function watchChildCompletion(
  onDone: () => void,
  opts?: { intervalMs?: number; maxAttempts?: number },
): void {
  stopChildCompletionWatch()

  const intervalMs = opts?.intervalMs ?? 1200
  const maxAttempts = opts?.maxAttempts ?? 20
  const watchStartedAt = Date.now() - 500
  const watchId = activeWatchId
  let attempt = 0

  const scheduleNext = () => {
    activeTimer = setTimeout(() => {
      activeTimer = null
      void tick()
    }, intervalMs)
  }

  const tick = async () => {
    if (watchId !== activeWatchId) return
    attempt += 1

    try {
      const jobs = await fetchJobs("children.complete", 1)
      if (watchId !== activeWatchId) return

      if (!Array.isArray(jobs) || jobs.length === 0) {
        stopChildCompletionWatch()
        return
      }

      const job = jobs[0]
      if (
        job &&
        isTerminal(job.status) &&
        (Date.parse(job.finishedAt ?? job.createdAt) >= watchStartedAt || attempt >= 3)
      ) {
        stopChildCompletionWatch()
        onDone()
        return
      }
    } catch {
      if (watchId === activeWatchId) {
        stopChildCompletionWatch()
      }
      return
    }

    if (watchId !== activeWatchId) return

    if (attempt < maxAttempts) {
      scheduleNext()
    } else {
      stopChildCompletionWatch()
      onDone()
    }
  }

  scheduleNext()
}
