// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { SegmentedControl } from "./segmented-control"

describe("SegmentedControl", () => {
  it("renders group mode with aria-pressed and invokes onChange", () => {
    const onChange = vi.fn()
    render(
      <SegmentedControl
        ariaLabel="Chart granularity"
        value="month"
        onChange={onChange}
        options={[
          { value: "month", label: "By month" },
          { value: "year", label: "By year" },
        ]}
      />,
    )

    expect(screen.getByRole("group", { name: "Chart granularity" })).toBeInTheDocument()

    const monthBtn = screen.getByRole("button", { name: "By month" })
    const yearBtn = screen.getByRole("button", { name: "By year" })

    expect(monthBtn).toHaveAttribute("aria-pressed", "true")
    expect(yearBtn).toHaveAttribute("aria-pressed", "false")

    fireEvent.click(yearBtn)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith("year")
  })

  it("renders tablist mode with role=tab, aria-selected, id, and aria-controls", () => {
    const onChange = vi.fn()
    render(
      <SegmentedControl
        role="tablist"
        ariaLabel="Log pages"
        value="log"
        onChange={onChange}
        options={[
          { value: "log", label: "Log", id: "tab-log", ariaControls: "panel-log" },
          { value: "entries", label: "Entries (2)", id: "tab-entries", ariaControls: "panel-entries" },
        ]}
      />,
    )

    expect(screen.getByRole("tablist", { name: "Log pages" })).toBeInTheDocument()

    const logTab = screen.getByRole("tab", { name: "Log" })
    const entriesTab = screen.getByRole("tab", { name: "Entries (2)" })

    expect(logTab).toHaveAttribute("aria-selected", "true")
    expect(logTab).toHaveAttribute("id", "tab-log")
    expect(logTab).toHaveAttribute("aria-controls", "panel-log")
    expect(logTab).not.toHaveAttribute("aria-pressed")

    expect(entriesTab).toHaveAttribute("aria-selected", "false")
    expect(entriesTab).toHaveAttribute("id", "tab-entries")
    expect(entriesTab).toHaveAttribute("aria-controls", "panel-entries")

    fireEvent.click(entriesTab)
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith("entries")
  })

  it("applies secondary tone styling to the active button", () => {
    render(
      <SegmentedControl
        ariaLabel="Theme options"
        tone="secondary"
        value="dark"
        onChange={vi.fn()}
        options={[
          { value: "light", label: "Light" },
          { value: "dark", label: "Dark" },
        ]}
      />,
    )

    expect(screen.getByRole("button", { name: "Dark" })).toHaveClass("bg-secondary")
    expect(screen.getByRole("button", { name: "Light" })).not.toHaveClass("bg-secondary")
  })

  it("supports roving tabIndex and arrow/Home/End keyboard navigation in tablist mode", () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <SegmentedControl
        role="tablist"
        ariaLabel="Filter stats by type"
        value="all"
        onChange={onChange}
        options={[
          { value: "all", label: "All types" },
          { value: "movie", label: "Movie" },
          { value: "book", label: "Book" },
        ]}
      />,
    )

    const allTab = screen.getByRole("tab", { name: "All types" })
    const movieTab = screen.getByRole("tab", { name: "Movie" })
    const bookTab = screen.getByRole("tab", { name: "Book" })

    expect(allTab).toHaveAttribute("tabindex", "0")
    expect(movieTab).toHaveAttribute("tabindex", "-1")
    expect(bookTab).toHaveAttribute("tabindex", "-1")

    allTab.focus()
    fireEvent.keyDown(allTab, { key: "ArrowRight" })
    expect(onChange).toHaveBeenCalledWith("movie")
    expect(movieTab).toHaveFocus()

    rerender(
      <SegmentedControl
        role="tablist"
        ariaLabel="Filter stats by type"
        value="movie"
        onChange={onChange}
        options={[
          { value: "all", label: "All types" },
          { value: "movie", label: "Movie" },
          { value: "book", label: "Book" },
        ]}
      />,
    )

    fireEvent.keyDown(movieTab, { key: "End" })
    expect(onChange).toHaveBeenCalledWith("book")
    expect(bookTab).toHaveFocus()

    fireEvent.keyDown(bookTab, { key: "ArrowRight" })
    expect(onChange).toHaveBeenCalledWith("all")
    expect(allTab).toHaveFocus()

    fireEvent.keyDown(allTab, { key: "ArrowLeft" })
    expect(onChange).toHaveBeenCalledWith("book")
    expect(bookTab).toHaveFocus()

    fireEvent.keyDown(bookTab, { key: "Home" })
    expect(onChange).toHaveBeenCalledWith("all")
    expect(allTab).toHaveFocus()
  })
})
