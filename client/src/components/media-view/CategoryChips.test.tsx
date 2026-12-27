// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { CategoryChips, MAX_VISIBLE_CATEGORIES } from "./CategoryChips"

describe("CategoryChips", () => {
  it("renders nothing when tags and visible categories are empty", () => {
    const { container } = render(<CategoryChips categories={[]} />)
    expect(container.firstChild).toBeNull()

    const { container: hidden } = render(
      <CategoryChips categories={["Drama", "Sci-Fi"]} hideCategories />,
    )
    expect(hidden.firstChild).toBeNull()
  })

  it("renders all user tags even when hideCategories is true or there are more than 3 tags", async () => {
    const user = userEvent.setup()
    const onTagClick = vi.fn()
    const tags = [
      { id: "1", name: "comfort" },
      { id: "2", name: "2am" },
      { id: "3", name: "reread" },
      { id: "4", name: "favorite" },
    ]
    render(
      <CategoryChips
        tags={tags}
        categories={["Drama", "Thriller", "Mystery", "Action"]}
        hideCategories
        onTagClick={onTagClick}
      />,
    )

    for (const tag of tags) {
      expect(screen.getByRole("button", { name: `Filter by tag #${tag.name}` })).toBeInTheDocument()
    }
    expect(screen.queryByText("Drama")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /more categories/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Filter by tag #2am" }))
    expect(onTagClick).toHaveBeenCalledWith("2am")
  })

  it("caps provider categories at 3 and toggles the remaining categories", async () => {
    const user = userEvent.setup()
    const categories = ["Sci-Fi", "Adventure", "Drama", "Mystery", "Thriller"]

    expect(MAX_VISIBLE_CATEGORIES).toBe(3)
    render(<CategoryChips categories={categories} />)

    expect(screen.getByText("Sci-Fi")).toBeInTheDocument()
    expect(screen.getByText("Adventure")).toBeInTheDocument()
    expect(screen.getByText("Drama")).toBeInTheDocument()
    expect(screen.queryByText("Mystery")).not.toBeInTheDocument()
    expect(screen.queryByText("Thriller")).not.toBeInTheDocument()

    const expandBtn = screen.getByRole("button", { name: "Show 2 more categories" })
    expect(expandBtn).toHaveTextContent("+2")
    expect(expandBtn).toHaveAttribute("aria-expanded", "false")

    await user.click(expandBtn)

    expect(screen.getByText("Mystery")).toBeInTheDocument()
    expect(screen.getByText("Thriller")).toBeInTheDocument()
    const collapseBtn = screen.getByRole("button", { name: "Show fewer categories" })
    expect(collapseBtn).toHaveTextContent("Show less")
    expect(collapseBtn).toHaveAttribute("aria-expanded", "true")

    await user.click(collapseBtn)

    expect(screen.queryByText("Mystery")).not.toBeInTheDocument()
    expect(screen.queryByText("Thriller")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Show 2 more categories" })).toBeInTheDocument()
  })

  it("does not show an overflow button when categories are within the cap", () => {
    render(<CategoryChips categories={["One", "Two", "Three"]} />)
    expect(screen.getByText("One")).toBeInTheDocument()
    expect(screen.getByText("Two")).toBeInTheDocument()
    expect(screen.getByText("Three")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /categories/i })).not.toBeInTheDocument()
  })
})
