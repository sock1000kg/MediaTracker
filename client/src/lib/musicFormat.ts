export const COVER_ART_ARCHIVE_URL = "https://coverartarchive.org"
export const COVER_ART_ARCHIVE_ATTRIBUTION_TEXT = "Covers from the Cover Art Archive"
export const MUSICBRAINZ_URL = "https://musicbrainz.org"
export const MUSICBRAINZ_ATTRIBUTION_TEXT = "Data from MusicBrainz"

export function formatTrackDuration(durationSec: number | null | undefined): string | null {
  if (durationSec == null || Number.isNaN(Number(durationSec)) || Number(durationSec) <= 0) return null
  const total = Math.round(Number(durationSec))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${s < 10 ? "0" : ""}${s}`
}

export function buildMusicBrainzReleaseGroupUrl(releaseGroupId: string): string {
  return `https://musicbrainz.org/release-group/${encodeURIComponent(releaseGroupId)}`
}

export function buildMusicBrainzRecordingUrl(recordingId: string): string {
  return `https://musicbrainz.org/recording/${encodeURIComponent(recordingId)}`
}

/** A release's MusicBrainz type for display: "Album", "EP · Compilation", "Album · Live"; null when unknown. */
export function releaseTypeLabel(details: unknown): string | null {
  const d = (details && typeof details === "object" ? details : {}) as { format?: unknown; formatTags?: unknown }
  if (typeof d.format !== "string" || !d.format.trim()) return null
  const tags = Array.isArray(d.formatTags) ? d.formatTags.filter((t): t is string => typeof t === "string" && t.trim() !== "") : []
  return [d.format, ...tags].join(" · ")
}

/** Track number from details.trackNumber, else track.position, else fallback. */
export function trackPositionOf(track: { details?: unknown; position?: number | null }, fallback: number): number {
  const d = (track.details && typeof track.details === "object" ? track.details : {}) as { trackNumber?: unknown }
  if (typeof d.trackNumber === "number") return d.trackNumber
  return typeof track.position === "number" ? track.position : fallback
}
