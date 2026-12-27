// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import Homepage from "./Homepage"

const usePreferencesMock = vi.fn()

vi.mock("@/hooks/usePreferences", () => ({
  usePreferences: () => usePreferencesMock(),
}))

vi.mock("@/hooks/useIsDesktop", () => ({
  useIsDesktop: () => true,
}))

vi.mock("@/components/SidebarDude", () => ({
  default: () => <div data-testid="sidebar-dude" />,
}))

vi.mock("@/components/ThemeToggle", () => ({
  default: () => <div data-testid="theme-toggle" />,
}))

vi.mock("@/features/home/HomeSection", () => ({
  default: () => <div data-testid="home-section">Home Section</div>,
}))
vi.mock("@/features/logs/LogSection", () => ({
  default: () => <div data-testid="logs-section">Logs Section</div>,
}))
vi.mock("@/features/media/MediaSection", () => ({
  default: () => <div data-testid="medias-section">Medias Section</div>,
}))
vi.mock("@/features/collections/CollectionsSection", () => ({
  default: () => <div data-testid="collections-section">Collections Section</div>,
}))
vi.mock("@/features/media/MediaTypeSection", () => ({
  default: () => <div data-testid="media-types-section">Media Types Section</div>,
}))
vi.mock("@/features/stats/StatsSection", () => ({
  default: () => <div data-testid="stats-section">Stats Section</div>,
}))
vi.mock("@/features/search/BookSearchSection", () => ({
  default: () => <div data-testid="book-search-section">Books Search</div>,
}))
vi.mock("@/features/search/MusicSearchSection", () => ({
  default: () => <div data-testid="music-search-section">Music Search</div>,
}))
vi.mock("@/features/search/AnimeSearchSection", () => ({
  default: () => <div data-testid="anime-search-section">Anime Search</div>,
}))
vi.mock("@/features/search/MovieSearchSection", () => ({
  default: () => <div data-testid="movie-search-section">Movie Search</div>,
}))
vi.mock("@/features/search/TvSearchSection", () => ({
  default: () => <div data-testid="tv-search-section">TV Search</div>,
}))
vi.mock("@/features/search/GameSearchSection", () => ({
  default: () => <div data-testid="game-search-section">Game Search</div>,
}))
vi.mock("@/features/settings/Settings", () => ({
  default: () => <div data-testid="settings-section">Settings Section</div>,
}))

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location-probe">{location.pathname + location.search}</div>
}

function renderHomepage(initialEntry: string) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <LocationProbe />
        <Routes>
          <Route path="/homepage/*" element={<Homepage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe("Homepage URL-backed routes", () => {
  beforeEach(() => {
    usePreferencesMock.mockReturnValue({
      prefs: {},
      isLoaded: true,
      isSettled: true,
      updatePrefs: vi.fn(),
    })
  })

  it("renders StatsSection at /homepage/stats and marks Stats nav button aria-current='page'", async () => {
    renderHomepage("/homepage/stats")

    expect(await screen.findByTestId("stats-section")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Stats" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("button", { name: "Logs" })).not.toHaveAttribute("aria-current")
  })

  it("updates the URL and renders the target section when clicking another nav item", async () => {
    renderHomepage("/homepage/logs")

    expect(await screen.findByTestId("logs-section")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "Collections" }))

    expect(await screen.findByTestId("collections-section")).toBeInTheDocument()
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/homepage/collections")
    expect(screen.getByRole("button", { name: "Collections" })).toHaveAttribute("aria-current", "page")
  })

  it("redirects /homepage to prefs.defaultTab once preferences settle", async () => {
    usePreferencesMock.mockReturnValue({
      prefs: { defaultTab: "collections" },
      isLoaded: true,
      isSettled: true,
      updatePrefs: vi.fn(),
    })

    renderHomepage("/homepage")

    expect(await screen.findByTestId("collections-section")).toBeInTheDocument()
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/homepage/collections")
  })

  it("redirects /homepage to /homepage/logs when preferences settle with no defaultTab (or on error)", async () => {
    usePreferencesMock.mockReturnValue({
      prefs: {},
      isLoaded: false,
      isSettled: true,
      updatePrefs: vi.fn(),
    })

    renderHomepage("/homepage")

    expect(await screen.findByTestId("logs-section")).toBeInTheDocument()
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/homepage/logs")
  })

  it("waits to redirect /homepage while preferences are not settled", () => {
    usePreferencesMock.mockReturnValue({
      prefs: {},
      isLoaded: false,
      isSettled: false,
      updatePrefs: vi.fn(),
    })

    renderHomepage("/homepage")

    expect(screen.getByTestId("location-probe")).toHaveTextContent(/^\/homepage$/)
    expect(screen.queryByTestId("logs-section")).not.toBeInTheDocument()
  })

  it("redirects unknown /homepage/* paths to /homepage/logs", async () => {
    renderHomepage("/homepage/does-not-exist")

    expect(await screen.findByTestId("logs-section")).toBeInTheDocument()
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/homepage/logs")
  })

  it("restores per-tab query strings when switching away and back", async () => {
    renderHomepage("/homepage/logs?type=book&sort=rating:desc")

    expect(await screen.findByTestId("logs-section")).toBeInTheDocument()
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/homepage/logs?type=book&sort=rating:desc")

    fireEvent.click(screen.getByRole("button", { name: "Collections" }))
    expect(await screen.findByTestId("collections-section")).toBeInTheDocument()
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/homepage/collections")

    fireEvent.click(screen.getByRole("button", { name: "Logs" }))
    expect(await screen.findByTestId("logs-section")).toBeInTheDocument()
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/homepage/logs?type=book&sort=rating:desc")
  })

  it("keeps the current query string when clicking the already-active tab", async () => {
    renderHomepage("/homepage/logs?type=book&sort=rating:desc")

    expect(await screen.findByTestId("logs-section")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Logs" }))
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/homepage/logs?type=book&sort=rating:desc")
  })

  it("renders HomeSection at /homepage/home and supports defaultTab: 'home'", async () => {
    usePreferencesMock.mockReturnValue({
      prefs: { defaultTab: "home" },
      isLoaded: true,
      isSettled: true,
      updatePrefs: vi.fn(),
    })

    renderHomepage("/homepage")

    expect(await screen.findByTestId("home-section")).toBeInTheDocument()
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/homepage/home")
    expect(screen.getByRole("button", { name: "Home" })).toHaveAttribute("aria-current", "page")
  })
})
