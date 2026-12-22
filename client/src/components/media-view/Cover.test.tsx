// @vitest-environment jsdom
import { describe, expect, it } from "vitest"
import { render, screen, fireEvent } from "@testing-library/react"
import { Cover } from "./Cover"

describe("Cover component", () => {
  it("renders image when imageUrl is provided", () => {
    const { container } = render(<Cover id={1} title="Loveless" imageUrl="https://coverartarchive.org/release/123/front-250" aspect="square" size="row" />)
    const img = container.querySelector("img")
    expect(img).toBeInTheDocument()
    expect(img).toHaveAttribute("src", "https://coverartarchive.org/release/123/front-250")
  })

  it("renders lettered fallback when imageUrl is null", () => {
    const { container } = render(<Cover id={1} title="Loveless" imageUrl={null} aspect="square" size="row" />)
    expect(container.querySelector("img")).toBeNull()
    expect(screen.getByText("L")).toBeInTheDocument()
  })

  it("falls back to lettered block on image load error", () => {
    const { container } = render(<Cover id={2} title="Souvlaki" imageUrl="https://coverartarchive.org/release/404/front-250" aspect="square" size="tile" />)
    const img = container.querySelector("img")
    expect(img).toBeInTheDocument()

    // Simulate 404 image load error
    fireEvent.error(img!)

    expect(container.querySelector("img")).toBeNull()
    expect(screen.getByText("S")).toBeInTheDocument()
  })

  it("falls back from Steam library_600x900.jpg to header.jpg, then to the lettered block", () => {
    const { container } = render(
      <Cover
        id={3}
        title="PEAK"
        imageUrl="https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/3527290/library_600x900.jpg"
        aspect="wide"
        size="tile"
      />
    )
    const img = container.querySelector("img")!
    expect(img).toHaveAttribute(
      "src",
      "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/3527290/library_600x900.jpg"
    )

    fireEvent.error(img)
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/3527290/header.jpg"
    )

    fireEvent.error(container.querySelector("img")!)
    expect(container.querySelector("img")).toBeNull()
    expect(screen.getByText("P")).toBeInTheDocument()
  })
})
