// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render, screen } from "@testing-library/react"
import {
  CHROME_TRANSITION_LOCK_MS,
  MobileScrollChromeProvider,
  useMobileScrollChrome,
} from "./MobileScrollChromeContext"
import { PageShell } from "./PageShell"

function ScrollProbe() {
  const { chromeHidden, onContentScroll } = useMobileScrollChrome()
  return (
    <div>
      <span data-testid="state">{chromeHidden ? "hidden" : "visible"}</span>
      <button
        type="button"
        onClick={() => onContentScroll?.({ scrollTop: 40, scrollHeight: 1200, clientHeight: 600 })}
      >
        anchor-40
      </button>
      <button
        type="button"
        onClick={() => onContentScroll?.({ scrollTop: 90, scrollHeight: 1200, clientHeight: 600 })}
      >
        down-90
      </button>
      <button
        type="button"
        onClick={() => onContentScroll?.({ scrollTop: 0, scrollHeight: 1200, clientHeight: 600 })}
      >
        clamp-0
      </button>
      <button
        type="button"
        onClick={() => onContentScroll?.({ scrollTop: 75, scrollHeight: 1200, clientHeight: 600 })}
      >
        scroll-75
      </button>
      <button
        type="button"
        onClick={() => onContentScroll?.({ scrollTop: 50, scrollHeight: 1200, clientHeight: 600 })}
      >
        up-50
      </button>
    </div>
  )
}

describe("MobileScrollChromeProvider", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("ignores layout-clamp scroll events during transition cooldown and re-anchors afterwards", () => {
    vi.useFakeTimers()
    render(
      <MobileScrollChromeProvider isDesktop={false} resetKey="/homepage/logs">
        <ScrollProbe />
      </MobileScrollChromeProvider>,
    )

    expect(screen.getByTestId("state")).toHaveTextContent("visible")

    fireEvent.click(screen.getByRole("button", { name: "anchor-40" }))
    fireEvent.click(screen.getByRole("button", { name: "down-90" }))
    expect(screen.getByTestId("state")).toHaveTextContent("hidden")

    // Synthetic clamp to 0 inside cooldown window must not re-show chrome
    fireEvent.click(screen.getByRole("button", { name: "clamp-0" }))
    expect(screen.getByTestId("state")).toHaveTextContent("hidden")

    // First event after cooldown re-anchors at 75 without revealing
    act(() => {
      vi.advanceTimersByTime(CHROME_TRANSITION_LOCK_MS + 10)
    })
    fireEvent.click(screen.getByRole("button", { name: "scroll-75" }))
    expect(screen.getByTestId("state")).toHaveTextContent("hidden")

    // Scrolling up >= 16px from new anchor (75 -> 50) reveals
    fireEvent.click(screen.getByRole("button", { name: "up-50" }))
    expect(screen.getByTestId("state")).toHaveTextContent("visible")
  })

  it("reveals collapsed PageShell header when focus moves inside it", () => {
    function ProbeWithPageShell() {
      const { chromeHidden, onContentScroll } = useMobileScrollChrome()
      return (
        <>
          <span data-testid="state">{chromeHidden ? "hidden" : "visible"}</span>
          <button
            type="button"
            onClick={() => onContentScroll?.({ scrollTop: 40, scrollHeight: 1200, clientHeight: 600 })}
          >
            anchor-40
          </button>
          <button
            type="button"
            onClick={() => onContentScroll?.({ scrollTop: 90, scrollHeight: 1200, clientHeight: 600 })}
          >
            down-90
          </button>
          <PageShell
            title="Logs"
            actions={<button type="button">Add log</button>}
          >
            <div>Body</div>
          </PageShell>
        </>
      )
    }

    render(
      <MobileScrollChromeProvider isDesktop={false} resetKey="/homepage/logs">
        <ProbeWithPageShell />
      </MobileScrollChromeProvider>,
    )

    fireEvent.click(screen.getByRole("button", { name: "anchor-40" }))
    fireEvent.click(screen.getByRole("button", { name: "down-90" }))
    expect(screen.getByTestId("state")).toHaveTextContent("hidden")

    fireEvent.focus(screen.getByRole("button", { name: "Add log" }))
    expect(screen.getByTestId("state")).toHaveTextContent("visible")
  })

  it("does not collapse chrome on upward scroll after showChrome() mid-list (hidden or visible)", () => {
    vi.useFakeTimers()
    function MidListProbe() {
      const { chromeHidden, onContentScroll, showChrome } = useMobileScrollChrome()
      return (
        <>
          <span data-testid="state">{chromeHidden ? "hidden" : "visible"}</span>
          <button
            type="button"
            onClick={() => onContentScroll?.({ scrollTop: 500, scrollHeight: 1500, clientHeight: 600 })}
          >
            at-500
          </button>
          <button
            type="button"
            onClick={() => onContentScroll?.({ scrollTop: 490, scrollHeight: 1500, clientHeight: 600 })}
          >
            up-490
          </button>
          <button type="button" onClick={() => showChrome?.()}>
            focus-header
          </button>
        </>
      )
    }

    render(
      <MobileScrollChromeProvider isDesktop={false} resetKey="/homepage/logs">
        <MidListProbe />
      </MobileScrollChromeProvider>,
    )

    // Scroll to 500 to hide chrome, then let transition cooldown finish
    fireEvent.click(screen.getByRole("button", { name: "at-500" }))
    expect(screen.getByTestId("state")).toHaveTextContent("hidden")
    act(() => {
      vi.advanceTimersByTime(CHROME_TRANSITION_LOCK_MS + 10)
    })

    // Reveal via focus/showChrome while hidden -> arms transition lock & re-anchor
    fireEvent.click(screen.getByRole("button", { name: "focus-header" }))
    expect(screen.getByTestId("state")).toHaveTextContent("visible")

    // Layout-shift scroll event during cooldown must not collapse chrome
    fireEvent.click(screen.getByRole("button", { name: "at-500" }))
    expect(screen.getByTestId("state")).toHaveTextContent("visible")

    // After cooldown, upward scroll 500 -> 490 re-anchors and stays visible
    act(() => {
      vi.advanceTimersByTime(CHROME_TRANSITION_LOCK_MS + 10)
    })
    fireEvent.click(screen.getByRole("button", { name: "at-500" }))
    fireEvent.click(screen.getByRole("button", { name: "up-490" }))
    expect(screen.getByTestId("state")).toHaveTextContent("visible")

    // Calling showChrome while already visible is a no-op (keeps anchor intact)
    fireEvent.click(screen.getByRole("button", { name: "focus-header" }))
    fireEvent.click(screen.getByRole("button", { name: "up-490" }))
    expect(screen.getByTestId("state")).toHaveTextContent("visible")
  })
})
