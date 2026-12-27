import { useEffect, useRef } from "react"
import { usePreferences } from "@/hooks/usePreferences"
import { sortPrefsToCriteria } from "@/lib/preferences"
import type { SortCriterion } from "@/types/sort"
import type { Preferences, SortPref } from "@/types/user"

/**
 * Applies a saved default sort preference once when preferences load,
 * unless the user has already modified sorts manually.
 */
export function useSyncedDefaultSort(
  selectPref: (prefs: Preferences) => SortPref[] | undefined,
  replaceSorts: (sorts: SortCriterion[]) => void,
  hasExplicitSort = false,
) {
  const { prefs, isLoaded: prefsLoaded } = usePreferences()
  const sortsTouched = useRef(false)
  const defaultSortApplied = useRef(false)
  const prefValue = selectPref(prefs)

  const markSorted = <A extends unknown[]>(fn: (...a: A) => void) => (...a: A) => {
    sortsTouched.current = true
    fn(...a)
  }

  useEffect(() => {
    if (!prefsLoaded || defaultSortApplied.current) return
    defaultSortApplied.current = true
    if (hasExplicitSort) return
    const criteria = sortPrefsToCriteria(prefValue)
    if (criteria && !sortsTouched.current) replaceSorts(criteria)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefsLoaded, prefValue])

  return { markSorted }
}
