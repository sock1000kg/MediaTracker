import { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { usePreferences } from "@/hooks/usePreferences"
import { cn } from "@/lib/utils"

const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong")

export function ConnectedHandlesSection() {
  const { prefs, updatePrefsAsync } = usePreferences()
  const [listenbrainz, setListenbrainz] = useState(prefs.handles?.listenbrainz ?? "")
  const [steam, setSteam] = useState(prefs.handles?.steam ?? "")
  const [anilist, setAniList] = useState(prefs.handles?.anilist ?? "")
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(() => () => clearTimeout(timer.current), [])

  const flashSaved = (message: string) => {
    setSaved(message)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setSaved(null), 2000)
  }

  const prefsLb = prefs.handles?.listenbrainz ?? ""
  const prefsSteam = prefs.handles?.steam ?? ""
  const prefsAniList = prefs.handles?.anilist ?? ""

  useEffect(() => {
    setListenbrainz(prefsLb)
    setSteam(prefsSteam)
    setAniList(prefsAniList)
  }, [prefsLb, prefsSteam, prefsAniList])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setIsSaving(true)
    try {
      await updatePrefsAsync({
        handles: {
          listenbrainz: listenbrainz.trim() || null,
          steam: steam.trim() || null,
          anilist: anilist.trim() || null,
        },
      })
      flashSaved("Saved")
    } catch (err) {
      setError(errMsg(err))
    } finally {
      setIsSaving(false)
    }
  }

  const statusMessage = error ?? saved

  return (
    <section className="rounded-xl border border-border bg-card p-5 shadow-paper space-y-4">
      <h2 className="font-display text-lg font-semibold">Connected handles</h2>
      <p className="text-xs text-muted-foreground">
        Link your public usernames to populate the Recent Activity inbox on Home. Nothing is logged automatically.
      </p>
      <form onSubmit={submit} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="handle-listenbrainz">ListenBrainz username</Label>
          <Input
            id="handle-listenbrainz"
            placeholder="e.g. username"
            value={listenbrainz}
            onChange={(e) => setListenbrainz(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">No API key needed.</p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="handle-steam">Steam ID or profile URL</Label>
          <Input
            id="handle-steam"
            placeholder="SteamID64, vanity name, or profile URL"
            value={steam}
            onChange={(e) => setSteam(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            Requires a Steam API key in Settings → API Keys.
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="handle-anilist">AniList username</Label>
          <Input
            id="handle-anilist"
            placeholder="e.g. username"
            value={anilist}
            onChange={(e) => setAniList(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">No API key needed.</p>
        </div>

        <div className="flex items-center gap-3 pt-1">
          <Button type="submit" variant="amber" size="sm" disabled={isSaving}>
            {isSaving ? "Saving…" : "Save handles"}
          </Button>
          <p
            role="status"
            aria-live="polite"
            className={cn(
              statusMessage ? "min-h-5 text-sm" : "sr-only",
              error ? "text-destructive" : "text-link"
            )}
          >
            {statusMessage}
          </p>
        </div>
      </form>
    </section>
  )
}
