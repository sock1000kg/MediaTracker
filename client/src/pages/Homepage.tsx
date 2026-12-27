import { Suspense, lazy, useEffect, useRef, useState } from "react"
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom"

import { usePreferences } from "@/hooks/usePreferences"
import type { StartTab } from "@/types/user"
import { pickLoadingLine } from "@/lib/whimsy"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { SectionErrorBoundary } from "@/components/layout/SectionErrorBoundary"
import { MobileScrollChromeProvider, useMobileScrollChrome } from "@/components/layout/MobileScrollChromeContext"
import ThemeToggle from "@/components/ThemeToggle"
import SidebarDude from "@/components/SidebarDude"
import { signOut } from "@/api/clientWrapper"
import { useNavGlance } from "@/pages/useNavGlance"
import { useIsDesktop } from "@/hooks/useIsDesktop"

import { BarChart3, BookOpen, Clapperboard, Film, Gamepad2, Home, Layers, Library, ListOrdered, LogOut, Menu, Music, ScrollText, Settings as SettingsIcon, Tv, type LucideIcon } from "lucide-react"

const HomeSection = lazy(() => import("@/features/home/HomeSection"))
const LogsSection = lazy(() => import("@/features/logs/LogSection"))
const MediasSection = lazy(() => import("@/features/media/MediaSection"))
const CollectionsSection = lazy(() => import("@/features/collections/CollectionsSection"))
const MediaTypesSection = lazy(() => import("@/features/media/MediaTypeSection"))
const StatsSection = lazy(() => import("@/features/stats/StatsSection"))
const BooksSearchSection = lazy(() => import("@/features/search/BookSearchSection"))
const MusicSearchSection = lazy(() => import("@/features/search/MusicSearchSection"))
const AnimeSearchSection = lazy(() => import("@/features/search/AnimeSearchSection"))
const MovieSearchSection = lazy(() => import("@/features/search/MovieSearchSection"))
const TvSearchSection = lazy(() => import("@/features/search/TvSearchSection"))
const GameSearchSection = lazy(() => import("@/features/search/GameSearchSection"))
const Settings = lazy(() => import("@/features/settings/Settings"))

export type Tab = "home" | "logs" | "medias" | "collections" | "mediaTypes" | "stats" | "settings" | "bookSearch" | "musicSearch" | "animeSearch" | "movieSearch" | "tvSearch" | "gameSearch" | "defaultSearch" //Tabs in homepage

type RoutableTab = Exclude<Tab, "defaultSearch">

const TAB_PATHS: Record<RoutableTab, string> = {
  home: "home",
  logs: "logs",
  medias: "medias",
  collections: "collections",
  mediaTypes: "media-types",
  stats: "stats",
  settings: "settings",
  bookSearch: "search/books",
  musicSearch: "search/music",
  animeSearch: "search/anime",
  movieSearch: "search/movies",
  tvSearch: "search/tv",
  gameSearch: "search/games",
}

const PATH_TO_TAB = Object.entries(TAB_PATHS) as [RoutableTab, string][]

function tabFromPathname(pathname: string): RoutableTab {
  const relative = pathname.replace(/^\/homepage\/?/, "").replace(/\/+$/, "")
  for (const [tab, path] of PATH_TO_TAB) {
    if (relative === path || relative.startsWith(`${path}/`)) return tab
  }
  return "logs"
}

interface NavItem { tab: RoutableTab; label: string; icon: LucideIcon }

const NAV_ITEMS: NavItem[] = [
  { tab: "home", label: "Home", icon: Home },
  { tab: "logs", label: "Logs", icon: ScrollText },
  { tab: "medias", label: "Your media", icon: Library },
  { tab: "collections", label: "Collections", icon: ListOrdered },
  { tab: "mediaTypes", label: "Media types", icon: Layers },
  { tab: "stats", label: "Stats", icon: BarChart3 },
]

const FIND_ITEMS: NavItem[] = [
  { tab: "bookSearch", label: "Books", icon: BookOpen },
  { tab: "musicSearch", label: "Music", icon: Music },
  { tab: "animeSearch", label: "Anime & manga", icon: Clapperboard },
  { tab: "movieSearch", label: "Movies", icon: Film },
  { tab: "tvSearch", label: "TV", icon: Tv },
  { tab: "gameSearch", label: "Games", icon: Gamepad2 },
]

const SETTINGS_ITEM: NavItem = { tab: "settings", label: "Settings", icon: SettingsIcon }

function SectionLoadingFallback() {
  const [loadingLine] = useState(() => pickLoadingLine())
  return (
    <div className="flex h-full items-center justify-center p-6">
      <p className="animate-pulse text-sm text-muted-foreground">{loadingLine}</p>
    </div>
  )
}

function DefaultTabRedirect({ defaultTab, isSettled }: { defaultTab?: StartTab | Tab; isSettled: boolean }) {
  if (!isSettled) return <SectionLoadingFallback />
  const targetTab: RoutableTab =
    defaultTab && defaultTab in TAB_PATHS ? (defaultTab as RoutableTab) : "logs"
  return <Navigate to={`/homepage/${TAB_PATHS[targetTab]}`} replace />
}

function MobileTopHeader({
  logo,
  menuOpen,
  onOpenMenu,
}: {
  logo: React.ReactNode
  menuOpen: boolean
  onOpenMenu: () => void
}) {
  const { chromeHidden, showChrome } = useMobileScrollChrome()

  useEffect(() => {
    if (menuOpen) showChrome?.()
  }, [menuOpen, showChrome])

  const collapsed = chromeHidden && !menuOpen

  return (
    <div
      className={`grid shrink-0 transition-[grid-template-rows,opacity] duration-200 motion-reduce:transition-none ${
        collapsed ? "grid-rows-[0fr] opacity-0 pointer-events-none" : "grid-rows-[1fr] opacity-100"
      }`}
    >
      <div className="overflow-hidden">
        <header
          onFocusCapture={() => showChrome?.()}
          className="flex shrink-0 items-center justify-between border-b border-border bg-sidebar px-4 py-2 pt-[max(0.5rem,env(safe-area-inset-top))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]"
        >
          {logo}
          <Button variant="ghost" size="icon" aria-label="Open menu" aria-expanded={menuOpen} onClick={onOpenMenu}>
            <Menu />
          </Button>
        </header>
      </div>
    </div>
  )
}

export default function Homepage() {
  const location = useLocation()
  const navigate = useNavigate()
  const activeTab = tabFromPathname(location.pathname)
  const [menuOpen, setMenuOpen] = useState(false)
  const isDesktop = useIsDesktop()
  const { glance, navProps } = useNavGlance()
  const { prefs, isSettled } = usePreferences()
  const lastSearchByTabRef = useRef<Partial<Record<RoutableTab, string>>>({})

  useEffect(() => {
    lastSearchByTabRef.current[activeTab] = location.search
  }, [activeTab, location.search])

  const chooseTab = (tab: RoutableTab) => {
    if (tab !== activeTab) {
      const savedSearch = lastSearchByTabRef.current[tab] ?? ""
      navigate(`/homepage/${TAB_PATHS[tab]}${savedSearch}`)
    }
    setMenuOpen(false)
  }

  // Don't let the sheet reopen by itself when the window is narrowed again
  useEffect(() => {
    if (isDesktop) setMenuOpen(false)
  }, [isDesktop])

  const renderItem = ({ tab, label, icon: Icon }: NavItem) => {
    const active = activeTab === tab
    return (
      <Button
        key={tab}
        variant="ghost"
        aria-current={active ? "page" : undefined}
        className={`h-8 w-full justify-start gap-2.5 rounded-lg px-2.5 text-sm ${
          active
            ? "bg-card font-semibold text-foreground hover:bg-card hover:text-foreground dark:hover:bg-card"
            : "font-normal text-muted-foreground hover:bg-card/60 hover:text-foreground dark:hover:bg-card/60"
        }`}
        onClick={() => chooseTab(tab)}
        {...navProps}
      >
        <Icon className="size-4 shrink-0" aria-hidden="true" />
        {label}
      </Button>
    )
  }

  const navList = (
    <nav aria-label="Main" className="-mr-2 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain pr-2">
      {NAV_ITEMS.map(renderItem)}
      <p className="mt-4 mb-1 px-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Find something</p>
      {FIND_ITEMS.map(renderItem)}
      <div className="mt-auto flex flex-col gap-0.5 pt-3">
        {renderItem(SETTINGS_ITEM)}
        <ThemeToggle />
        <Button
          variant="ghost"
          className="h-8 w-full justify-start gap-2.5 rounded-lg px-2.5 text-sm font-normal text-muted-foreground hover:bg-card/60 hover:text-foreground dark:hover:bg-card/60"
          onClick={() => void signOut()}
        >
          <LogOut className="size-4 shrink-0" aria-hidden="true" />
          Log out
        </Button>
      </div>
    </nav>
  )

  const logo = (
    <div className="flex items-center gap-2">
      <SidebarDude glance={glance} size={32} activeTab={activeTab} />
      <span className="font-display text-base font-semibold">MediaTracker</span>
    </div>
  )

  return (
    <MobileScrollChromeProvider isDesktop={isDesktop} resetKey={location.pathname}>
    <div className={`flex h-dvh ${isDesktop ? "flex-row" : "flex-col"}`}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-md focus:ring-2 focus:ring-ring"
      >
        Skip to content
      </a>
      {isDesktop ? (
        /* Left sidebar (≥ 1024px) */
        <aside className="flex w-52 shrink-0 flex-col gap-3 border-r border-border bg-sidebar p-3">
          {logo}
          {navList}
        </aside>
      ) : (
        <>
          {/* Top bar (< 1024px) */}
          <MobileTopHeader logo={logo} menuOpen={menuOpen} onOpenMenu={() => setMenuOpen(true)} />
          <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
            <DialogContent className="top-0 left-0 flex h-dvh max-h-dvh w-72 max-w-[85vw] translate-x-0 translate-y-0 flex-col gap-4 rounded-none rounded-r-lg bg-sidebar p-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] data-[state=open]:slide-in-from-left data-[state=closed]:slide-out-to-left data-[state=open]:zoom-in-100 data-[state=closed]:zoom-out-100 sm:max-w-[85vw]">
              <DialogTitle className="font-display">Menu</DialogTitle>
              <DialogDescription className="sr-only">Navigate between pages</DialogDescription>
              {navList}
            </DialogContent>
          </Dialog>
        </>
      )}

      {/* Display user's contents */}
      <main id="main-content" className="min-w-0 flex-1 overflow-hidden">
        <SectionErrorBoundary
          resetKey={location.pathname}
          onGoHome={() => navigate("/homepage/logs")}
        >
          <Suspense fallback={<SectionLoadingFallback />}>
            <Routes>
              <Route index element={<DefaultTabRedirect defaultTab={prefs.defaultTab} isSettled={isSettled} />} />
              <Route path={TAB_PATHS.home} element={<HomeSection />} />
              <Route path={TAB_PATHS.logs} element={<LogsSection />} />
              <Route path={TAB_PATHS.medias} element={<MediasSection />} />
              <Route path={TAB_PATHS.collections} element={<CollectionsSection />} />
              <Route path={TAB_PATHS.mediaTypes} element={<MediaTypesSection />} />
              <Route path={TAB_PATHS.stats} element={<StatsSection />} />
              <Route path={TAB_PATHS.bookSearch} element={<BooksSearchSection />} />
              <Route path={TAB_PATHS.musicSearch} element={<MusicSearchSection />} />
              <Route path={TAB_PATHS.animeSearch} element={<AnimeSearchSection />} />
              <Route path={TAB_PATHS.movieSearch} element={<MovieSearchSection />} />
              <Route path={TAB_PATHS.tvSearch} element={<TvSearchSection />} />
              <Route path={TAB_PATHS.gameSearch} element={<GameSearchSection />} />
              <Route path={TAB_PATHS.settings} element={<Settings />} />
              <Route path="*" element={<Navigate to="/homepage/logs" replace />} />
            </Routes>
          </Suspense>
        </SectionErrorBoundary>
      </main>
    </div>
    </MobileScrollChromeProvider>
  )
}
