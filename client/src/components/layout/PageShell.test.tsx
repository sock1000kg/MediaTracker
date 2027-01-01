// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { PageShell } from "./PageShell"
import { useIsDesktop } from "@/hooks/useIsDesktop"

vi.mock("@/hooks/useIsDesktop", () => ({
  useIsDesktop: vi.fn(),
}))

const mockedUseIsDesktop = vi.mocked(useIsDesktop)

function dispatchScroll(
  el: HTMLElement,
  { scrollTop, scrollHeight = 1200, clientHeight = 600 }: { scrollTop: number; scrollHeight?: number; clientHeight?: number },
) {
  Object.defineProperty(el, "scrollTop", { value: scrollTop, configurable: true })
  Object.defineProperty(el, "scrollHeight", { value: scrollHeight, configurable: true })
  Object.defineProperty(el, "clientHeight", { value: clientHeight, configurable: true })
  fireEvent.scroll(el)
}

describe("PageShell", () => {
  beforeEach(() => {
    mockedUseIsDesktop.mockReset()
  })

  it("hides sticky header on mobile downward scroll past header height and reveals on upward scroll", () => {
    mockedUseIsDesktop.mockReturnValue(false)

    const { container } = render(
      <PageShell title="Logs" actions={<button type="button">Add log</button>}>
        <div>Body content</div>
      </PageShell>,
    )

    const scrollContainer = container.querySelector(".overflow-y-auto") as HTMLElement
    const stickyHeader = container.querySelector(".sticky") as HTMLElement
    expect(scrollContainer).toBeTruthy()
    expect(stickyHeader).toBeTruthy()

    Object.defineProperty(stickyHeader, "offsetHeight", { value: 100, configurable: true })

    // Initially visible
    expect(stickyHeader.className).toContain("translate-y-0")
    expect(stickyHeader.className).not.toContain("-translate-y-full")

    // Within headerHeight -> stays visible
    dispatchScroll(scrollContainer, { scrollTop: 100 })
    expect(stickyHeader.className).toContain("translate-y-0")
    expect(stickyHeader.className).not.toContain("-translate-y-full")

    // Scroll down past headerHeight + HEADER_HIDE_DELTA (100 + 28 = 128) -> hides
    dispatchScroll(scrollContainer, { scrollTop: 140 })
    expect(stickyHeader.className).toContain("-translate-y-full")
    expect(stickyHeader.className).toContain("pointer-events-none")

    // Scroll up by >= HEADER_REVEAL_DELTA (140 - 20 = 120) -> reveals with scrolled background
    dispatchScroll(scrollContainer, { scrollTop: 120 })
    expect(stickyHeader.className).toContain("translate-y-0")
    expect(stickyHeader.className).not.toContain("-translate-y-full")
    expect(stickyHeader.className).toContain("bg-background/95")
  })

  it("reveals hidden sticky header on mobile when focus moves inside it", () => {
    mockedUseIsDesktop.mockReturnValue(false)

    const { container } = render(
      <PageShell title="Logs" actions={<button type="button">Add log</button>}>
        <div>Body content</div>
      </PageShell>,
    )

    const scrollContainer = container.querySelector(".overflow-y-auto") as HTMLElement
    const stickyHeader = container.querySelector(".sticky") as HTMLElement
    Object.defineProperty(stickyHeader, "offsetHeight", { value: 100, configurable: true })

    // Hide header via downward scroll
    dispatchScroll(scrollContainer, { scrollTop: 100 })
    dispatchScroll(scrollContainer, { scrollTop: 150 })
    expect(stickyHeader.className).toContain("-translate-y-full")

    // Focus inside header -> reveals it
    fireEvent.focus(screen.getByRole("button", { name: "Add log" }))
    expect(stickyHeader.className).toContain("translate-y-0")
    expect(stickyHeader.className).not.toContain("-translate-y-full")
  })

  it("never hides header on desktop", () => {
    mockedUseIsDesktop.mockReturnValue(true)

    const { container } = render(
      <PageShell title="Logs" actions={<button type="button">Add log</button>}>
        <div>Body content</div>
      </PageShell>,
    )

    // Desktop uses static header outside scroll container (no sticky wrapper)
    expect(container.querySelector(".sticky")).toBeNull()

    const scrollContainer = container.querySelector(".overflow-y-auto") as HTMLElement
    expect(scrollContainer).toBeTruthy()

    dispatchScroll(scrollContainer, { scrollTop: 400 })
    expect(container.innerHTML).not.toContain("-translate-y-full")
    expect(screen.getByRole("heading", { name: "Logs" })).toBeVisible()
  })
})
