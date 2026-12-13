import { useEffect, useSyncExternalStore } from "react"
import { Monitor, Moon, Sun } from "lucide-react"
import {
  commitThemePref,
  getThemePref,
  subscribeThemePref,
  subscribeToSystemTheme,
  type ThemePref,
} from "@/lib/theme"
import { cn } from "@/lib/utils"
import { SegmentedControl, type SegmentedOption } from "@/components/ui/segmented-control"

const OPTIONS: readonly SegmentedOption<ThemePref>[] = [
  { value: "light", ariaLabel: "Light theme", label: <Sun className="size-4" aria-hidden="true" /> },
  { value: "dark", ariaLabel: "Dark theme", label: <Moon className="size-4" aria-hidden="true" /> },
  { value: "system", ariaLabel: "Follow the system theme", label: <Monitor className="size-4" aria-hidden="true" /> },
]

interface ThemeIconSwitchProps {
  className?: string
}

export default function ThemeIconSwitch({ className }: ThemeIconSwitchProps) {
  const currentPref = useSyncExternalStore(subscribeThemePref, getThemePref, () => "system" as ThemePref)

  useEffect(() => {
    return subscribeToSystemTheme()
  }, [])

  return (
    <SegmentedControl
      options={OPTIONS}
      value={currentPref}
      onChange={commitThemePref}
      ariaLabel="Theme options"
      tone="secondary"
      size="icon"
      className={cn("p-0.5 bg-card shadow-paper", className)}
    />
  )
}
