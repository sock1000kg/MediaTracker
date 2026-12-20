// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest"
import { screen, fireEvent, waitFor, within, act } from "@testing-library/react"
import { renderWithProviders } from "@/test/render"
import { ApiKeyForm } from "./ApiKeysForm"
import { getApiKeys, addApiKey, updateApiKey, deleteApiKey } from "@/api/apiKey"

vi.mock("@/api/apiKey", () => ({
  getApiKeys: vi.fn(),
  addApiKey: vi.fn(),
  updateApiKey: vi.fn(),
  deleteApiKey: vi.fn(),
}))

describe("ApiKeyForm", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getApiKeys).mockResolvedValue([])
    vi.mocked(addApiKey).mockResolvedValue({ service: "bgg", key: "mock-key" })
    vi.mocked(updateApiKey).mockResolvedValue({ service: "bgg", key: "mock-key" })
    vi.mocked(deleteApiKey).mockResolvedValue({ message: "Key deleted" })
  })

  it("shows all four services, and the two INFO TEXT paragraphs are present verbatim", async () => {
    renderWithProviders(<ApiKeyForm />)

    // Two INFO TEXT paragraphs present verbatim
    const p1 = screen.getByText(
      "Please register and enter your own API keys for these services, otherwise your searches will not be available."
    )
    expect(p1).toBeInTheDocument()

    const p2 = screen.getByText(
      "Your API keys will not be displayed again. Please store them somewhere safe before submitting."
    )
    expect(p2).toBeInTheDocument()

    // All three services shown, Last.fm removed
    expect(screen.queryByText("Last.fm")).toBeNull()
    // TMDB's label is its logo (their attribution rules), with the "not endorsed" notice under the input
    expect(screen.getByRole("img", { name: "TMDB" })).toBeInTheDocument()
    expect(screen.getByText(/not endorsed or certified by TMDB/)).toBeInTheDocument()
    expect(screen.getByText("RAWG")).toBeInTheDocument()
    expect(screen.getByText("BoardGameGeek")).toBeInTheDocument()
  })

  it("a failing update or delete leaves the typed text in the input, while success clears it", async () => {
    vi.mocked(getApiKeys).mockResolvedValue([
      { service: "bgg", key: "bgg-key" },
    ])

    renderWithProviders(<ApiKeyForm />)

    // Wait for the query to resolve and show the Update button for BGG
    const updateBtn = await screen.findByRole("button", { name: "Update" })
    expect(updateBtn).toBeInTheDocument()

    const bggInput = screen.getByPlaceholderText(
      "BoardGameGeek application token. Used for board game search."
    )
    expect(bggInput).toBeInTheDocument()

    // Type new text
    fireEvent.change(bggInput, { target: { value: "invalid-token" } })
    expect(bggInput).toHaveValue("invalid-token")

    // 1. Failing update keeps typed text
    vi.mocked(updateApiKey).mockRejectedValueOnce(new Error("Invalid token rejected"))
    const bggForm = bggInput.closest("form")!
    fireEvent.submit(bggForm)

    await waitFor(() => {
      expect(screen.getByText("Invalid token rejected")).toBeInTheDocument()
    })
    expect(bggInput).toHaveValue("invalid-token")

    // 2. Failing delete keeps typed text
    vi.mocked(deleteApiKey).mockRejectedValueOnce(new Error("Delete failed on network"))
    const deleteBtn = within(bggForm).getByRole("button", { name: "Delete" })
    fireEvent.click(deleteBtn)

    // Confirmation dialog opens without calling deleteApiKey until confirmed
    expect(screen.getByText("Remove BoardGameGeek API key?")).toBeInTheDocument()
    expect(deleteApiKey).not.toHaveBeenCalled()

    // Clicking Cancel closes the dialog without calling deleteApiKey
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }))
    await waitFor(() => {
      expect(screen.queryByText("Remove BoardGameGeek API key?")).toBeNull()
    })
    expect(deleteApiKey).not.toHaveBeenCalled()

    // Re-open and confirm delete
    fireEvent.click(deleteBtn)
    fireEvent.click(screen.getByRole("button", { name: "Remove key" }))

    await waitFor(() => {
      expect(screen.getByText("Delete failed on network")).toBeInTheDocument()
    })
    expect(bggInput).toHaveValue("invalid-token")
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()

    // 3. Successful update clears typed text
    vi.mocked(updateApiKey).mockResolvedValueOnce({ service: "bgg", key: "mock-key" })
    fireEvent.submit(bggForm)

    await waitFor(() => {
      expect(bggInput).toHaveValue("")
    })

    // 4. Successful delete clears typed text
    fireEvent.change(bggInput, { target: { value: "to-delete" } })
    expect(bggInput).toHaveValue("to-delete")
    vi.mocked(deleteApiKey).mockResolvedValueOnce({ message: "Key deleted" })
    fireEvent.click(deleteBtn)
    fireEvent.click(screen.getByRole("button", { name: "Remove key" }))

    await waitFor(() => {
      expect(bggInput).toHaveValue("")
    })
  })

  it("hides Delete when unconfigured, shows Configured and Delete when configured, masks inputs by default, and keeps errors visible", async () => {
    vi.mocked(getApiKeys).mockResolvedValue([
      { service: "bgg", key: "bgg-key" },
    ])

    renderWithProviders(<ApiKeyForm />)

    // Wait for BGG to show Configured
    expect(await screen.findByText("Configured")).toBeInTheDocument()

    // BGG (configured) has Delete; TMDB & RAWG (unconfigured) do not
    const deleteButtons = screen.getAllByRole("button", { name: "Delete" })
    expect(deleteButtons).toHaveLength(1)

    const bggInput = screen.getByPlaceholderText(
      "BoardGameGeek application token. Used for board game search."
    )
    const bggForm = bggInput.closest("form")!
    expect(within(bggForm).getByText("Configured")).toBeInTheDocument()
    expect(within(bggForm).getByRole("button", { name: "Delete" })).toBeInTheDocument()

    const rawgInput = screen.getByPlaceholderText("RAWG API Key. Used for game search.")
    const rawgForm = rawgInput.closest("form")!
    expect(within(rawgForm).queryByText("Configured")).toBeNull()
    expect(within(rawgForm).queryByRole("button", { name: "Delete" })).toBeNull()

    // Inputs are masked (password) by default and can be toggled
    expect(bggInput).toHaveAttribute("type", "password")
    const toggleBtn = within(bggForm).getByRole("button", { name: "Show key" })
    fireEvent.click(toggleBtn)
    expect(bggInput).toHaveAttribute("type", "text")
    expect(within(bggForm).getByRole("button", { name: "Hide key" })).toBeInTheDocument()

    // Error message is rendered with role="alert" and persists past 3s
    vi.useFakeTimers()
    try {
      vi.mocked(updateApiKey).mockRejectedValueOnce(new Error("Persistent error"))
      fireEvent.change(bggInput, { target: { value: "bad-key" } })
      await act(async () => {
        fireEvent.submit(bggForm)
      })

      const alert = screen.getByRole("alert")
      expect(alert).toHaveTextContent("Persistent error")

      await act(async () => {
        vi.advanceTimersByTime(4000)
      })
      expect(screen.getByRole("alert")).toHaveTextContent("Persistent error")
    } finally {
      vi.useRealTimers()
    }
  })

  it("a failing create renders the error alert and preserves the typed value in the input, while success clears it", async () => {
    vi.mocked(getApiKeys).mockResolvedValue([])

    renderWithProviders(<ApiKeyForm />)

    const bggInput = await screen.findByPlaceholderText(
      "BoardGameGeek application token. Used for board game search."
    )
    const bggForm = bggInput.closest("form")!

    fireEvent.change(bggInput, { target: { value: "new-bgg-token" } })
    expect(bggInput).toHaveValue("new-bgg-token")

    vi.mocked(addApiKey).mockRejectedValueOnce(new Error("Create failed"))
    fireEvent.submit(bggForm)

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Create failed")
    })
    expect(bggInput).toHaveValue("new-bgg-token")

    vi.mocked(addApiKey).mockResolvedValueOnce({ service: "bgg", key: "new-bgg-token" })
    fireEvent.submit(bggForm)

    await waitFor(() => {
      expect(bggInput).toHaveValue("")
    })
  })
})
