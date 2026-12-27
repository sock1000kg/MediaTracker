import { Search, SlidersHorizontal, ArrowUpDown, Filter, X, ArrowUp, ArrowDown, ChevronLeft, ChevronRight } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuItem, DropdownMenuCheckboxItem } from "@/components/ui/dropdown-menu"
import { type SortField, type SortCriterion } from "@/types/sort"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { filterValues } from "@/lib/filterValues"

export type BadgeColor = "stone" | "amber" | "blue"

const BADGE_STYLES: Record<BadgeColor, string> = {
    stone: "bg-muted text-foreground border-border",
    amber: "bg-tag text-tag-foreground border-tag",
    blue: "bg-card text-link border-link/40",
}

interface DataControlsProps {
    searchQuery: string
    setSearchQuery: (val: string) => void
    addSort: (field: SortField) => void
    activeSorts: SortCriterion[]
    toggleSortDirection: (id: string) => void
    removeSort: (id: string) => void
    clearSorts?: () => void
    availableSorts: { value: string; label: string }[]
    filterOptions: { id: string; label: string; values: string[]; badgeColor?: BadgeColor; searchable?: boolean }[]
    activeFilters: Record<string, string[]>
    toggleFilter: (id: string, val: string) => void
    clearFilter?: (id: string) => void
    clearAll: () => void,
    extraControls?: ReactNode
    /** Rendered as the first item of the top controls row (e.g. a create button) */
    leadingControls?: ReactNode
}

const AUTO_SEARCHABLE_OVER = 12

type FilterOption = DataControlsProps["filterOptions"][number]

/**
 * One "+ Filter" menu for every filter, like Sort. It opens on the list of filters (with how many values
 * each has on); picking one drills into its values, ticked when on, with a back arrow. `level` is the
 * filter being shown, null for the list. With `searchable`, an input at the top filters the values.
 */
function FilterMenu({ options, activeFilters, toggleFilter, clearFilter, open, onOpenChange, level, onLevel }: {
    options: FilterOption[]
    activeFilters: Record<string, string[]>
    toggleFilter: (id: string, val: string) => void
    clearFilter?: (id: string) => void
    open: boolean
    onOpenChange: (open: boolean) => void
    level: string | null
    onLevel: (id: string | null) => void
}) {
    const [search, setSearch] = useState("")
    const searchRef = useRef<HTMLInputElement>(null)
    const opt = options.find((o) => o.id === level) ?? null
    const selected = opt ? activeFilters[opt.id] ?? [] : []
    const searchable = !!opt && (!!opt.searchable || opt.values.length > AUTO_SEARCHABLE_OVER)
    const { values, noMatches } = opt && searchable
        ? filterValues(opt.values, search, selected)
        : { values: opt?.values ?? [], noMatches: false }
    const activeCount = Object.values(activeFilters).flat().length

    // Radix focuses the menu itself after it mounts, so move focus to the search box on the next frame
    useEffect(() => {
        if (!open || !searchable) return
        const id = requestAnimationFrame(() => searchRef.current?.focus())
        return () => cancelAnimationFrame(id)
    }, [open, searchable, level])

    const go = (id: string | null) => { setSearch(""); onLevel(id) }
    const placeholder = opt ? `Search ${opt.id === "category" ? "categories" : opt.label.toLowerCase()}…` : ""

    // Radix focuses an item on pointer move, and the content itself on item pointer leave; both would pull
    // focus out of the search box mid-typing. Preventing the event skips Radix's (composed) handler.
    const keepSearchFocus = (e: { preventDefault: () => void }) => {
        if (searchable && document.activeElement === searchRef.current) e.preventDefault()
    }

    return (
        <DropdownMenu open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) go(null) }}>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="outline"
                    aria-label={activeCount > 0 ? `Filter, ${activeCount} on` : "Filter"}
                    className={`w-fit h-8 shrink-0 gap-1.5 rounded-full bg-card px-2.5 sm:px-3 font-normal text-xs sm:text-sm ${activeCount > 0 ? "border-primary" : "border-border-strong"}`}
                >
                    <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Filter</span>
                    {activeCount > 0 && (
                        <span aria-hidden="true" className="min-w-4.5 rounded-full bg-primary px-1 text-[11px] font-semibold leading-4.5 text-primary-foreground tabular-nums">
                            {activeCount}
                        </span>
                    )}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60 max-h-80 overflow-y-auto">
                {!opt ? (
                    <>
                        <DropdownMenuLabel>Filter by</DropdownMenuLabel>
                        <DropdownMenuSeparator />
                        {options.map((o) => {
                            const on = (activeFilters[o.id] ?? []).length
                            return (
                                <DropdownMenuItem key={o.id} onSelect={(e) => { e.preventDefault(); go(o.id) }}>
                                    <span className="flex-1">{o.label}</span>
                                    {on > 0
                                        ? <span className="min-w-4.5 rounded-full bg-primary px-1 text-center text-[11px] font-semibold leading-4.5 text-primary-foreground tabular-nums">{on}<span className="sr-only"> on</span></span>
                                        : <span className="text-xs text-muted-foreground tabular-nums">{o.values.length}</span>}
                                    <ChevronRight className="text-muted-foreground" aria-hidden="true" />
                                </DropdownMenuItem>
                            )
                        })}
                    </>
                ) : (
                    <>
                        <DropdownMenuItem onSelect={(e) => { e.preventDefault(); go(null) }} className="text-xs font-medium text-muted-foreground">
                            <ChevronLeft aria-hidden="true" />
                            <span>{opt.label}</span>
                            <span className="sr-only">, back to all filters</span>
                        </DropdownMenuItem>
                        {searchable && (
                            <div className="sticky top-0 bg-popover z-10 px-1 pb-1">
                                <Input
                                    ref={searchRef}
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    placeholder={placeholder}
                                    aria-label={placeholder}
                                    className="h-8"
                                    onClick={(e) => e.stopPropagation()}
                                    onKeyDown={(e) => {
                                        // Radix uses key presses for typeahead/navigation; keep them for the input,
                                        // except Escape (closes), ArrowDown (to the first item) and Tab
                                        if (e.key === "Escape" || e.key === "Tab") return
                                        e.stopPropagation()
                                        if (e.key === "ArrowDown") {
                                            e.preventDefault()
                                            const menu = e.currentTarget.closest<HTMLElement>("[role='menu']")
                                            menu?.querySelector<HTMLElement>("[role='menuitemcheckbox']:not([data-disabled])")?.focus()
                                        }
                                    }}
                                />
                            </div>
                        )}
                        <DropdownMenuSeparator />
                        {noMatches && <div className="px-2 py-1.5 text-sm text-muted-foreground">No matches</div>}
                        {values.map((val) => (
                            <DropdownMenuCheckboxItem
                                key={val}
                                checked={selected.includes(val)}
                                onPointerMove={keepSearchFocus}
                                onPointerLeave={keepSearchFocus}
                                onSelect={(e) => { e.preventDefault(); toggleFilter(opt.id, val) }}
                            >
                                <span className="capitalize">{val}</span>
                            </DropdownMenuCheckboxItem>
                        ))}
                        {selected.length > 0 && (
                            <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                    className="justify-center text-xs text-primary"
                                    onSelect={(e) => {
                                        e.preventDefault()
                                        if (clearFilter) clearFilter(opt.id)
                                        else selected.forEach((v) => toggleFilter(opt.id, v))
                                    }}
                                >
                                    Clear {opt.label.toLowerCase()}
                                </DropdownMenuItem>
                            </>
                        )}
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

export function DataControls({ 
    searchQuery, setSearchQuery, 
    addSort, activeSorts, toggleSortDirection, removeSort, clearSorts,
    availableSorts,
    filterOptions,
    activeFilters, toggleFilter, clearFilter,
    clearAll,
    extraControls,
    leadingControls
}: DataControlsProps) {

  const hasActiveFilters = activeSorts.length > 0 || Object.values(activeFilters).flat().length > 0
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterLevel, setFilterLevel] = useState<string | null>(null)
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false)
  const mobileSearchRef = useRef<HTMLInputElement>(null)
  const openFilter = (id: string) => { setFilterLevel(id); setFilterOpen(true) }

  useEffect(() => {
    if (!mobileSearchOpen) return
    const id = requestAnimationFrame(() => mobileSearchRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [mobileSearchOpen])

  return (
    // Added max-w-full to prevent it from blowing out layout
    <div className="flex flex-col gap-2 sm:gap-3 w-full max-w-full">
        {/* Top Row: Controls */}
        <div className="flex flex-nowrap sm:flex-wrap items-center justify-start gap-1.5 sm:gap-2 overflow-x-auto sm:overflow-visible">
             {leadingControls}
             {/* Mobile search toggle */}
             <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Search"
                aria-expanded={mobileSearchOpen}
                onClick={() => setMobileSearchOpen((o) => !o)}
                className="relative h-8 w-8 shrink-0 rounded-full border-border-strong bg-card sm:hidden"
             >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                {searchQuery.trim().length > 0 && !mobileSearchOpen && (
                    <span aria-hidden="true" className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary" />
                )}
             </Button>

             {/* Desktop search input */}
             <div className="relative hidden sm:block sm:w-64 lg:w-72">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input 
                    value={searchQuery} 
                    onChange={e => setSearchQuery(e.target.value)} 
                    placeholder="Search..." 
                    className="pl-9 h-9 rounded-full border-border-strong bg-card" 
                />
             </div>
             
             {/* SORTS */}
             <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="outline"
                        aria-label={activeSorts.length > 0 ? `Sort, ${activeSorts.length} on` : "Sort"}
                        className={`w-fit h-8 shrink-0 gap-1.5 rounded-full bg-card px-2.5 sm:px-3 font-normal text-xs sm:text-sm ${activeSorts.length > 0 ? "border-primary" : "border-border-strong"}`}
                    >
                        <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="hidden sm:inline">Sort</span>
                        {activeSorts.length > 0 && (
                            <span aria-hidden="true" className="min-w-4.5 rounded-full bg-primary px-1 text-[11px] font-semibold leading-4.5 text-primary-foreground tabular-nums">
                                {activeSorts.length}
                            </span>
                        )}
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-56">
                    <DropdownMenuLabel>Sort by</DropdownMenuLabel>
                    <DropdownMenuSeparator />
                    {availableSorts.map((f) => {
                        const active = activeSorts.find((s) => s.field === f.value)
                        return (
                            <DropdownMenuCheckboxItem
                                key={f.value}
                                checked={Boolean(active)}
                                onSelect={(e) => {
                                    e.preventDefault()
                                    if (active) removeSort(active.id)
                                    else addSort(f.value as SortField)
                                }}
                            >
                                <span className="flex-1">{f.label}</span>
                                {active && (
                                    active.direction === "asc"
                                        ? <ArrowUp className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                                        : <ArrowDown className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                                )}
                            </DropdownMenuCheckboxItem>
                        )
                    })}
                    {activeSorts.length > 0 && (
                        <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                                className="justify-center text-xs text-primary"
                                onSelect={(e) => {
                                    e.preventDefault()
                                    if (clearSorts) clearSorts()
                                    else activeSorts.forEach((s) => removeSort(s.id))
                                }}
                            >
                                Clear sorts
                            </DropdownMenuItem>
                        </>
                    )}
                </DropdownMenuContent>
             </DropdownMenu>

            {/* FILTERS */}
            {filterOptions.length > 0 && (
                <FilterMenu
                    options={filterOptions}
                    activeFilters={activeFilters}
                    toggleFilter={toggleFilter}
                    clearFilter={clearFilter}
                    open={filterOpen}
                    onOpenChange={setFilterOpen}
                    level={filterLevel}
                    onLevel={setFilterLevel}
                />
            )}

             {/* Extra Controls (Group By, etc) */}
             {extraControls && (
                <>
                    <div className="w-[1px] h-6 bg-border mx-1 hidden sm:block" />
                    {extraControls}
                </>
             )}
        </div>

        {/* Expandable mobile search row */}
        {mobileSearchOpen && (
            <div className="relative w-full sm:hidden">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                    ref={mobileSearchRef}
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Search..."
                    aria-label="Search"
                    className="h-9 rounded-full border-border-strong bg-card pl-9 pr-8"
                />
                <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                        setSearchQuery("")
                        setMobileSearchOpen(false)
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:text-foreground"
                >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
            </div>
        )}

        {/* Bottom Row: Badges & Clear All */}
        {hasActiveFilters && (
            <div className="flex flex-nowrap sm:flex-wrap gap-1.5 sm:gap-2 items-center justify-start overflow-x-auto sm:overflow-visible pt-1 animate-in fade-in slide-in-from-top-1">
                <span className="shrink-0 text-xs font-medium text-muted-foreground mr-1">Active:</span>

                {activeSorts.map((sort) => {
                    const label = availableSorts.find(f => f.value === sort.field)?.label
                    return (
                        <div
                        key={sort.id}
                        className="shrink-0 flex items-center gap-1 bg-card text-foreground border border-link/40 rounded-full px-2.5 py-0.5 text-xs cursor-pointer hover:border-link transition-colors select-none group"
                        onClick={() => toggleSortDirection(sort.id)}
                        >
                        <span className="text-link font-medium">{label}</span>
                        {sort.direction === "asc" ? (
                            <ArrowUp className="h-3 w-3 text-muted-foreground group-hover:text-link" />
                        ) : (
                            <ArrowDown className="h-3 w-3 text-muted-foreground group-hover:text-link" />
                        )}
                        <div className="w-[1px] h-3 bg-border mx-1" />
                        <button
                            onClick={(e) => {
                            e.stopPropagation()
                            removeSort(sort.id)
                            }}
                            className="text-muted-foreground hover:text-destructive"
                        >
                            <X className="h-3 w-3" />
                        </button>
                        </div>
                    )
                })}
                
                {Object.entries(activeFilters).map(([id, values]) => {
                    const option = filterOptions.find(o => o.id === id)
                    const colorClass = BADGE_STYLES[option?.badgeColor ?? "stone"]
                    
                    // Tapping a chip reopens the menu on that filter; the X removes just this value
                    return values.map((val) => (
                    <div key={`${id}-${val}`} className={`shrink-0 flex items-center gap-1 border rounded-full px-2.5 py-0.5 text-xs ${colorClass}`}>
                        <button type="button" onClick={() => openFilter(id)} className="flex items-center gap-1">
                            <Filter className={`h-3 w-3 opacity-50`} aria-hidden="true" />
                            {option && <span className="text-muted-foreground">{option.label}:{" "}</span>}
                            <span className="font-medium capitalize">{val}</span>
                        </button>
                        <button type="button" onClick={() => toggleFilter(id, val)} aria-label={`Remove ${val}`} className="ml-1 hover:opacity-100 opacity-60">
                        <X className="h-3 w-3" />
                        </button>
                    </div>
                    ))
                })}

                {/* Clear All Button - Moved inline with badges */}
                <Button 
                    variant="ghost" 
                    size="sm" 
                    onClick={clearAll} 
                    className="shrink-0 h-6 px-2 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                >
                    Clear all
                </Button>
            </div>
        )}
    </div>
  )
}