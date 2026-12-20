// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { SectionErrorBoundary } from "./SectionErrorBoundary"

function Bomb({ shouldThrow, message = "Boom!" }: { shouldThrow: boolean; message?: string }) {
  if (shouldThrow) throw new Error(message)
  return <div>Healthy content</div>
}

describe("SectionErrorBoundary", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("catches a child render error and renders fallback UI with error message", () => {
    render(
      <SectionErrorBoundary resetKey="/homepage/stats">
        <Bomb shouldThrow={true} message="Stats crashed" />
      </SectionErrorBoundary>
    )

    expect(screen.getByRole("alert")).toBeInTheDocument()
    expect(screen.getByText("Something went wrong in this view")).toBeInTheDocument()
    expect(screen.getByText("Stats crashed")).toBeInTheDocument()
    expect(screen.queryByText("Healthy content")).not.toBeInTheDocument()
  })

  it("retries rendering when Try again is clicked and recovers once error clears", () => {
    let shouldThrow = true
    function FlakyChild() {
      if (shouldThrow) throw new Error("Transient failure")
      return <div>Recovered content</div>
    }

    render(
      <SectionErrorBoundary resetKey="/homepage/logs">
        <FlakyChild />
      </SectionErrorBoundary>
    )

    expect(screen.getByRole("alert")).toBeInTheDocument()

    shouldThrow = false
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))

    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    expect(screen.getByText("Recovered content")).toBeInTheDocument()
  })

  it("automatically resets when resetKey changes", () => {
    const { rerender } = render(
      <SectionErrorBoundary resetKey="/homepage/stats">
        <Bomb shouldThrow={true} message="Stats crashed" />
      </SectionErrorBoundary>
    )

    expect(screen.getByRole("alert")).toBeInTheDocument()

    rerender(
      <SectionErrorBoundary resetKey="/homepage/logs">
        <Bomb shouldThrow={false} />
      </SectionErrorBoundary>
    )

    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    expect(screen.getByText("Healthy content")).toBeInTheDocument()
  })

  it("invokes onGoHome when Back to Logs is clicked", () => {
    const onGoHome = vi.fn()
    render(
      <SectionErrorBoundary resetKey="/homepage/stats" onGoHome={onGoHome}>
        <Bomb shouldThrow={true} message="Stats crashed" />
      </SectionErrorBoundary>
    )

    fireEvent.click(screen.getByRole("button", { name: "Back to Logs" }))
    expect(onGoHome).toHaveBeenCalledTimes(1)
  })
})
