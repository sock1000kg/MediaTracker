import { apiFetch } from "@/api/clientWrapper"
import type { MediaResult } from "@/types/search"

export type ActivitySource = "listenbrainz" | "steam" | "anilist"

export interface ActivitySourceStatus {
  configured: boolean
  status: "ok" | "error" | "missing_key" | "unconfigured"
  error?: string
}

export interface ActivityItem {
  id: string
  source: ActivitySource
  mediaType: "music" | "game" | "anime" | "manga"
  subtype?: "album" | "track" | null
  title: string
  creator: string | null
  year: string | null
  imageUrl: string | null
  externalId: { provider: string; id: string } | null
  activityAt: string | null
  subtitle: string
  alreadyLogged: boolean
  matchedLogId?: string | null
  initialPlaytimeMinutes?: number | null
  /** Pre-built MediaResult payload ready for PUT /media/media-log via LogJournalDialog */
  mediaResult: MediaResult
}

export interface ActivityFeedResponse {
  items: ActivityItem[]
  sources: Record<ActivitySource, ActivitySourceStatus>
}

export function fetchRecentActivity(): Promise<ActivityFeedResponse> {
  return apiFetch<ActivityFeedResponse>("/activity/recent")
}
