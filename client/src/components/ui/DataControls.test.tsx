// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest"
import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { DataControls } from "./DataControls"

const FILTERS = [
    { id: "type", label: "Type", values: ["book", "anime"] },
    { id: "tag", label: "Tag", values: ["comfort", "2am", "reread"], searchable: true },
]

// Real filter state, so ticking a value shows up as a chip and a count
function Harness({ onToggle, onClearFilter }: { onToggle?: (id: string, val: string) => void; onClearFilter?: (id: string) => void }) {
    const [active, setActive] = useState<Record<string, string[]>>({})
    const toggle = (id: string, val: string) => {
        onToggle?.(id, val)
        setActive((prev) => {
            const cur = prev[id] ?? []
            return { ...prev, [id]: cur.includes(val) ? cur.filter((v) => v !== val) : [...cur, val] }
        })
    }
    const clearFilter = (id: string) => {
        onClearFilter?.(id)
        setActive((prev) => {
            const next = { ...prev }
            delete next[id]
            return next
        })
    }
    return (
        <DataControls
            searchQuery="" setSearchQuery={() => {}}
            addSort={() => {}} activeSorts={[]} toggleSortDirection={() => {}} removeSort={() => {}}
            availableSorts={[]}
            filterOptions={FILTERS}
            activeFilters={active}
            toggleFilter={toggle}
            clearFilter={clearFilter}
            clearAll={() => setActive({})}
        />
    )
}

describe("DataControls filter menu", () => {
    it("shows one Filter button instead of a button per filter", () => {
        render(<Harness />)
        expect(screen.getByRole("button", { name: /^filter/i })).toBeInTheDocument()
        expect(screen.queryByRole("button", { name: "Type" })).not.toBeInTheDocument()
        expect(screen.queryByRole("button", { name: "Tag" })).not.toBeInTheDocument()
    })

    it("drills into a filter, ticks a value, and goes back to the list", async () => {
        const user = userEvent.setup()
        const onToggle = vi.fn()
        render(<Harness onToggle={onToggle} />)

        await user.click(screen.getByRole("button", { name: /^filter/i }))
        await user.click(await screen.findByRole("menuitem", { name: /^type/i }))
        await user.click(await screen.findByRole("menuitemcheckbox", { name: "anime" }))

        expect(onToggle).toHaveBeenCalledWith("type", "anime")
        expect(screen.getByRole("menuitemcheckbox", { name: "anime" })).toHaveAttribute("aria-checked", "true")

        await user.click(screen.getByRole("menuitem", { name: /back to all filters/i }))
        const typeItem = await screen.findByRole("menuitem", { name: /^type/i })
        expect(within(typeItem).getByText("1")).toBeInTheDocument()
    })

    it("counts active filters on the button and reopens a filter from its chip", async () => {
        const user = userEvent.setup()
        render(<Harness />)
        await user.click(screen.getByRole("button", { name: /^filter/i }))
        await user.click(await screen.findByRole("menuitem", { name: /^tag/i }))
        await user.click(await screen.findByRole("menuitemcheckbox", { name: "2am" }))
        await user.keyboard("{Escape}")

        expect(await screen.findByRole("button", { name: "Filter, 1 on" })).toBeInTheDocument()
        await user.click(screen.getByRole("button", { name: /tag:\s*2am/i }))
        expect(await screen.findByRole("menuitemcheckbox", { name: "2am" })).toHaveAttribute("aria-checked", "true")
    })

    it("searches within a searchable filter", async () => {
        const user = userEvent.setup()
        render(<Harness />)
        await user.click(screen.getByRole("button", { name: /^filter/i }))
        await user.click(await screen.findByRole("menuitem", { name: /^tag/i }))
        await user.type(await screen.findByRole("textbox", { name: /search tag/i }), "re")

        expect(screen.getByRole("menuitemcheckbox", { name: "reread" })).toBeInTheDocument()
        expect(screen.queryByRole("menuitemcheckbox", { name: "comfort" })).not.toBeInTheDocument()
    })

    it("removes a single value with the chip's X", async () => {
        const user = userEvent.setup()
        render(<Harness />)
        await user.click(screen.getByRole("button", { name: /^filter/i }))
        await user.click(await screen.findByRole("menuitem", { name: /^type/i }))
        await user.click(await screen.findByRole("menuitemcheckbox", { name: "book" }))
        await user.keyboard("{Escape}")

        await user.click(await screen.findByRole("button", { name: "Remove book" }))
        expect(screen.queryByRole("button", { name: /type:\s*book/i })).not.toBeInTheDocument()
    })

    it("calls clearFilter once to clear all selected values for a filter", async () => {
        const user = userEvent.setup()
        const onClearFilter = vi.fn()
        render(<Harness onClearFilter={onClearFilter} />)
        await user.click(screen.getByRole("button", { name: /^filter/i }))
        await user.click(await screen.findByRole("menuitem", { name: /^tag/i }))
        await user.click(await screen.findByRole("menuitemcheckbox", { name: "comfort" }))
        await user.click(await screen.findByRole("menuitemcheckbox", { name: "2am" }))
        await user.click(await screen.findByRole("menuitemcheckbox", { name: "reread" }))

        await user.click(await screen.findByRole("menuitem", { name: "Clear tag" }))
        expect(onClearFilter).toHaveBeenCalledTimes(1)
        expect(onClearFilter).toHaveBeenCalledWith("tag")
        expect(screen.getByRole("menuitemcheckbox", { name: "comfort" })).toHaveAttribute("aria-checked", "false")
        expect(screen.getByRole("menuitemcheckbox", { name: "2am" })).toHaveAttribute("aria-checked", "false")
        expect(screen.getByRole("menuitemcheckbox", { name: "reread" })).toHaveAttribute("aria-checked", "false")
    })
})

describe("DataControls mobile search and sort badge", () => {
    function SearchAndSortHarness({ onClearSorts }: { onClearSorts?: () => void }) {
        const [query, setQuery] = useState("")
        const [sorts, setSorts] = useState<{ id: string; field: "rating" | "title"; direction: "asc" | "desc" }[]>([])
        return (
            <DataControls
                searchQuery={query}
                setSearchQuery={setQuery}
                addSort={(field) => setSorts((prev) => [...prev, { id: field, field: field as "rating" | "title", direction: "desc" }])}
                activeSorts={sorts}
                toggleSortDirection={(id) => setSorts((prev) => prev.map((s) => (s.id === id ? { ...s, direction: s.direction === "asc" ? "desc" : "asc" } : s)))}
                removeSort={(id) => setSorts((prev) => prev.filter((s) => s.id !== id))}
                clearSorts={() => {
                    onClearSorts?.()
                    setSorts([])
                }}
                availableSorts={[
                    { value: "rating", label: "Rating" },
                    { value: "title", label: "Title" },
                ]}
                filterOptions={FILTERS}
                activeFilters={{}}
                toggleFilter={() => {}}
                clearAll={() => {
                    setQuery("")
                    setSorts([])
                }}
            />
        )
    }

    it("expands the mobile search input on toggle and clears/collapses on X", async () => {
        const user = userEvent.setup()
        render(<SearchAndSortHarness />)

        const toggleBtn = screen.getByRole("button", { name: "Search" })
        expect(toggleBtn).toHaveAttribute("aria-expanded", "false")
        expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument()

        await user.click(toggleBtn)
        expect(toggleBtn).toHaveAttribute("aria-expanded", "true")

        const mobileInput = screen.getByRole("textbox", { name: "Search" })
        await user.type(mobileInput, "dune")
        expect(mobileInput).toHaveValue("dune")

        await user.click(screen.getByRole("button", { name: "Clear search" }))
        expect(toggleBtn).toHaveAttribute("aria-expanded", "false")
        expect(screen.queryByRole("button", { name: "Clear search" })).not.toBeInTheDocument()
        expect(screen.queryByRole("textbox", { name: "Search" })).not.toBeInTheDocument()
    })

    it("collapses mobile search without clearing the query and preserves it on re-open", async () => {
        const user = userEvent.setup()
        render(<SearchAndSortHarness />)

        const toggleBtn = screen.getByRole("button", { name: "Search" })
        await user.click(toggleBtn)
        const mobileInput = screen.getByRole("textbox", { name: "Search" })
        await user.type(mobileInput, "dune")

        // Collapse via toggle button while query is active
        await user.click(toggleBtn)
        expect(toggleBtn).toHaveAttribute("aria-expanded", "false")
        expect(screen.queryByRole("textbox", { name: "Search" })).not.toBeInTheDocument()
        expect(toggleBtn.querySelector(".bg-primary")).toBeInTheDocument()

        // Re-expanding preserves the active query and hides the collapsed indicator dot
        await user.click(toggleBtn)
        expect(toggleBtn).toHaveAttribute("aria-expanded", "true")
        expect(screen.getByRole("textbox", { name: "Search" })).toHaveValue("dune")
        expect(toggleBtn.querySelector(".bg-primary")).not.toBeInTheDocument()
    })

    it("shows the active sort count on the Sort button", async () => {
        const user = userEvent.setup()
        render(<SearchAndSortHarness />)

        const sortBtn = screen.getByRole("button", { name: "Sort" })
        await user.click(sortBtn)
        await user.click(await screen.findByRole("menuitemcheckbox", { name: "Rating" }))
        await user.keyboard("{Escape}")

        expect(await screen.findByRole("button", { name: "Sort, 1 on" })).toBeInTheDocument()
        expect(within(screen.getByRole("button", { name: "Sort, 1 on" })).getByText("1")).toBeInTheDocument()
    })

    it("toggles sort options on and off with menuitemcheckbox and clears all with Clear sorts", async () => {
        const user = userEvent.setup()
        const onClearSorts = vi.fn()
        render(<SearchAndSortHarness onClearSorts={onClearSorts} />)

        await user.click(screen.getByRole("button", { name: "Sort" }))
        const ratingItem = await screen.findByRole("menuitemcheckbox", { name: "Rating" })
        const titleItem = await screen.findByRole("menuitemcheckbox", { name: "Title" })

        expect(ratingItem).toHaveAttribute("aria-checked", "false")
        await user.click(ratingItem)
        expect(ratingItem).toHaveAttribute("aria-checked", "true")

        // Clicking again toggles it off
        await user.click(ratingItem)
        expect(ratingItem).toHaveAttribute("aria-checked", "false")

        // Turn both on, then clear all via "Clear sorts"
        await user.click(ratingItem)
        await user.click(titleItem)
        expect(ratingItem).toHaveAttribute("aria-checked", "true")
        expect(titleItem).toHaveAttribute("aria-checked", "true")

        await user.click(await screen.findByRole("menuitem", { name: "Clear sorts" }))
        expect(onClearSorts).toHaveBeenCalledTimes(1)
        expect(ratingItem).toHaveAttribute("aria-checked", "false")
        expect(titleItem).toHaveAttribute("aria-checked", "false")
    })
})
