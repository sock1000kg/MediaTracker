// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ResultRow } from "./ResultRow"
import type { SearchResult } from "@/lib/resultView"

const book = (extra: Partial<SearchResult> = {}): SearchResult => ({
  source: "openlibrary", sourceId: "/works/OL1W", mediaType: "book",
  title: "L'étranger", creator: "Albert Camus", year: "1942", imageUrl: null, ...extra,
} as SearchResult)

describe("ResultRow", () => {
  it("a logged result shows Logged (2) and Edit log, and no Add entry button", async () => {
    const onLog = vi.fn()
    const user = userEvent.setup()
    render(<ResultRow result={book()} kind="book" isLogged entryCount={2} onLog={onLog} />)
    expect(screen.getByText("Logged (2)")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Add entry" })).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Edit log" }))
    expect(onLog).toHaveBeenCalledTimes(1)
  })

  it("shows plain Logged for a single entry, and nothing logged for an unlogged result", () => {
    const { rerender } = render(<ResultRow result={book()} kind="book" isLogged entryCount={1} onLog={vi.fn()} />)
    expect(screen.getByText("Logged")).toBeInTheDocument()
    rerender(<ResultRow result={book()} kind="book" isLogged={false} onLog={vi.fn()} />)
    expect(screen.queryByText(/Logged/)).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Add entry" })).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "+ Log" })).toBeInTheDocument()
  })

  it("an Open Library result shows the work title as the heading, with the matched edition as the subtitle", () => {
    render(<ResultRow result={book({ edition: { title: "The Stranger", language: "English" } })} kind="book" isLogged={false} onLog={vi.fn()} />)
    expect(screen.getByRole("heading", { name: "L'étranger" })).toBeInTheDocument()
    expect(screen.getByText("Matched edition: The Stranger (English)")).toBeInTheDocument()
  })

  it("without a different edition title there is no matched edition subtitle", () => {
    const { rerender } = render(<ResultRow result={book({ edition: { title: "L'étranger" } })} kind="book" isLogged={false} onLog={vi.fn()} />)
    expect(screen.queryByText(/Matched edition:/)).not.toBeInTheDocument()
    rerender(<ResultRow result={book()} kind="book" isLogged={false} onLog={vi.fn()} />)
    expect(screen.queryByText(/Matched edition:/)).not.toBeInTheDocument()
  })
})
