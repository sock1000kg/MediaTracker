import type { SortDirection, SortField } from "@/types/sort"
import type { ThemePref } from "@/lib/theme"

export type StartTab = "home" | "logs" | "medias" | "collections" | "mediaTypes" | "stats" | "settings" | "bookSearch" | "musicSearch" | "animeSearch" | "movieSearch" | "tvSearch" | "gameSearch"

export interface ConnectedHandles {
  listenbrainz?: string
  steam?: string
  anilist?: string
}

export interface SortPref {
  field: SortField
  direction: SortDirection
}

export interface Preferences {
  theme?: ThemePref
  defaultTab?: StartTab
  hideCategories?: boolean
  hideLogged?: { books?: boolean; music?: boolean; anime?: boolean; movies?: boolean; tv?: boolean; games?: boolean }
  defaultSort?: { logs?: SortPref[]; medias?: SortPref[] }
  handles?: ConnectedHandles
}

/** Top-level `null` removes a key; hideLogged / defaultSort / handles merge by sub-key. */
export interface PreferencesPatch {
  theme?: ThemePref | null
  defaultTab?: StartTab | null
  hideCategories?: boolean | null
  hideLogged?: { books?: boolean; music?: boolean; anime?: boolean; movies?: boolean; tv?: boolean; games?: boolean }
  defaultSort?: { logs?: SortPref[]; medias?: SortPref[] }
  handles?: { listenbrainz?: string | null; steam?: string | null; anilist?: string | null } | null
}

export interface UserProfile {
  id: string
  username: string
  displayName: string
  created_at: string
  preferences: Preferences | null
}
