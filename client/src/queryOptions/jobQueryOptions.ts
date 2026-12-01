import { queryOptions } from "@tanstack/react-query"
import { fetchJob, fetchJobs } from "@/api/jobs"

export const fetchLatestJobQueryOptions = (name: string) =>
  queryOptions({ queryKey: ["jobs", name, "latest"], queryFn: () => fetchJobs(name, 1) })

export const fetchJobQueryOptions = (id: string | null) =>
  queryOptions({ queryKey: ["job", id], queryFn: () => fetchJob(id!), enabled: id != null })
