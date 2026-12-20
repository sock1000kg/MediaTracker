// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest"
import { fireEvent, screen, within } from "@testing-library/react"
import { renderWithProviders } from "@/test/render"
import { UserSettingsForm } from "./UserSettingsForm"

const { setPrefMock } = vi.hoisted(() => ({
  setPrefMock: vi.fn(),
}))

vi.mock("@/api/user", () => ({
  fetchMe: vi.fn().mockResolvedValue({
    id: "u1",
    username: "alice",
    displayName: "Alice",
    preferences: {},
  }),
  updateProfile: vi.fn(),
  changePassword: vi.fn(),
  exportData: vi.fn(),
  deleteAccount: vi.fn(),
}))

vi.mock("@/hooks/usePreferences", () => ({
  PREFS_MUTATION_KEY: ["prefs"],
  usePreferences: () => ({
    prefs: {},
    updatePrefs: vi.fn(),
  }),
}))

vi.mock("@/hooks/useThemePref", () => ({
  useThemePref: () => ({
    pref: "system",
    setPref: setPrefMock,
  }),
}))

vi.mock("@/hooks/useLogsBackdrop", () => ({
  useLogsBackdrop: () => true,
}))

describe("UserSettingsForm", () => {
  beforeEach(() => {
    setPrefMock.mockClear()
  })

  it("renders Theme group, Page backdrops switch, and Default sort without Start on or Hide logged results", async () => {
    renderWithProviders(<UserSettingsForm />)

    expect(await screen.findByText("Preferences")).toBeInTheDocument()

    const themeGroup = screen.getByRole("group", { name: "Theme" })
    expect(themeGroup).toBeInTheDocument()
    const daylight = within(themeGroup).getByRole("button", { name: "Daylight" })
    const lamplight = within(themeGroup).getByRole("button", { name: "Lamplight" })
    const followWindow = within(themeGroup).getByRole("button", { name: "Follow the window" })
    expect(daylight).toHaveAttribute("aria-pressed", "false")
    expect(lamplight).toHaveAttribute("aria-pressed", "false")
    expect(followWindow).toHaveAttribute("aria-pressed", "true")

    fireEvent.click(lamplight)
    expect(setPrefMock).toHaveBeenCalledWith("dark")

    const backdropSwitch = screen.getByRole("switch", { name: "Page backdrops (the giant blue dude)" })
    expect(backdropSwitch).toHaveAttribute("aria-checked", "true")

    expect(screen.getByText("Default sort")).toBeInTheDocument()

    expect(screen.queryByLabelText("Start on")).not.toBeInTheDocument()
    expect(screen.queryByText("Start on")).not.toBeInTheDocument()
    expect(screen.queryByText("Hide logged results")).not.toBeInTheDocument()
  })
})
