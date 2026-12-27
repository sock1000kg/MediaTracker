import { useCallback } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { fetchMeQueryOptions } from "@/queryOptions/fetchMeQueryOptions"
import { fetchRecentActivityQueryOptions } from "@/queryOptions/activityQueryOptions"
import { updatePreferences } from "@/api/user"
import { mergePreferences } from "@/lib/preferences"
import type { Preferences, PreferencesPatch, UserProfile } from "@/types/user"

const EMPTY: Preferences = {}

export const PREFS_MUTATION_KEY = ["updatePreferences"] as const

export function usePreferences() {
  const queryClient = useQueryClient()
  const { data: me, isSuccess, isError } = useQuery({ ...fetchMeQueryOptions(), retry: 1 })
  const prefs: Preferences = me?.preferences ?? EMPTY

  const mutation = useMutation({
    mutationKey: PREFS_MUTATION_KEY,
    mutationFn: (patch: PreferencesPatch) => updatePreferences(patch),
    onMutate: async (patch) => {
      // No cached `me` yet: don't cancel the in-flight fetch, and skip the optimistic update
      const previous = queryClient.getQueryData<UserProfile>(fetchMeQueryOptions().queryKey)
      if (previous) {
        await queryClient.cancelQueries({ queryKey: fetchMeQueryOptions().queryKey })
        queryClient.setQueryData<UserProfile>(fetchMeQueryOptions().queryKey, {
          ...previous,
          preferences: mergePreferences(previous.preferences, patch),
        })
      }
      return { previous }
    },
    onError: (err, _patch, ctx) => {
      console.warn("Could not save preferences:", err instanceof Error ? err.message : err)
      if (ctx?.previous) queryClient.setQueryData(fetchMeQueryOptions().queryKey, ctx.previous)
    },
    onSuccess: (serverPrefs, patch) => {
      // If `me` isn't cached yet, onSettled's invalidation loads it (with these prefs)
      queryClient.setQueryData<UserProfile | undefined>(fetchMeQueryOptions().queryKey, (old) =>
        old ? { ...old, preferences: serverPrefs } : old
      )
      if (patch.handles !== undefined) {
        void queryClient.invalidateQueries({ queryKey: fetchRecentActivityQueryOptions().queryKey })
      }
    },
    onSettled: (_data, error, _patch, ctx) => {
      if (error || !ctx?.previous) queryClient.invalidateQueries({ queryKey: fetchMeQueryOptions().queryKey })
    },
  })

  const { mutate, mutateAsync } = mutation
  const updatePrefs = useCallback((patch: PreferencesPatch) => mutate(patch), [mutate])
  const updatePrefsAsync = useCallback((patch: PreferencesPatch) => mutateAsync(patch), [mutateAsync])

  return { prefs, isLoaded: isSuccess, isSettled: isSuccess || isError, updatePrefs, updatePrefsAsync }
}
