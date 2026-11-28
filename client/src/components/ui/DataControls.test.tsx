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
function Harness({ onToggle }: { onToggle?: (id: string, val: string) => void }) {
    const [active, setActive] = useState<Record<string, string[]>>({})
    const toggle = (id: string, val: string) => {
        onToggle?.(id, val)
        setActive((prev) => {
            const cur = prev[id] ?? []
            return { ...prev, [id]: cur.includes(val) ? cur.filter((v) => v !== val) : [...cur, val] }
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
})
