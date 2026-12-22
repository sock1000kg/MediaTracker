// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { MemoryRouter, useLocation } from "react-router-dom"
import Settings from "./Settings"

vi.mock("./UserSettingsForm", () => ({
  UserSettingsForm: () => <div data-testid="user-panel">User Settings</div>,
}))
vi.mock("./TagsManagementForm", () => ({
  TagsManagementForm: () => <div data-testid="tags-panel">Tags Settings</div>,
}))
vi.mock("./ApiKeysForm", () => ({
  ApiKeyForm: () => <div data-testid="api-keys-panel">API Keys Settings</div>,
}))
vi.mock("./ImportsForm", () => ({
  ImportsForm: ({ onNavigateToApiKeys }: { onNavigateToApiKeys: () => void }) => (
    <div data-testid="imports-panel">
      <button onClick={onNavigateToApiKeys}>Go to API Keys</button>
    </div>
  ),
}))

function LocationProbe() {
  const location = useLocation()
  return <div data-testid="location-probe">{location.search}</div>
}

function renderSettings(initialEntry = "/homepage/settings") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <LocationProbe />
      <Settings />
    </MemoryRouter>
  )
}

describe("Settings URL query tab sync", () => {
  it("opens the API Keys tab when ?tab=apiKeys is in the URL", () => {
    renderSettings("/homepage/settings?tab=apiKeys")

    expect(screen.getByRole("tab", { name: "API Keys" })).toHaveAttribute("aria-selected", "true")
    expect(screen.getByTestId("api-keys-panel")).toBeInTheDocument()
  })

  it("defaults to the User tab when ?tab is absent or invalid", () => {
    renderSettings("/homepage/settings?tab=notATab")

    expect(screen.getByRole("tab", { name: "User" })).toHaveAttribute("aria-selected", "true")
    expect(screen.getByTestId("user-panel")).toBeInTheDocument()
  })

  it("updates ?tab search param when selecting another tab", () => {
    renderSettings("/homepage/settings")

    fireEvent.click(screen.getByRole("tab", { name: "Tags" }))

    expect(screen.getByTestId("location-probe")).toHaveTextContent("?tab=tags")
    expect(screen.getByTestId("tags-panel")).toBeInTheDocument()
  })
})
