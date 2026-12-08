// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest"
import { screen } from "@testing-library/react"
import { QueryClientProvider, useQuery } from "@tanstack/react-query"
import { render } from "@testing-library/react"
import { createTestQueryClient } from "@/test/render"
import { fetchLogsQueryOptions } from "./fetchLogsQueryOptions"
import * as logsApi from "@/api/logs"

vi.mock("@/api/logs", () => ({ fetchLogs: vi.fn() }))

function Logs() {
  const { data } = useQuery(fetchLogsQueryOptions())
  return <p>{data ? `${data.length} logs` : "loading"}</p>
}

describe("list queries when their page is reopened", () => {
  it("refetch only if a change elsewhere invalidated them", async () => {
    vi.mocked(logsApi.fetchLogs).mockResolvedValue([])
    const queryClient = createTestQueryClient()
    const open = () => render(<QueryClientProvider client={queryClient}><Logs /></QueryClientProvider>)

    const first = open()
    await screen.findByText("0 logs")
    first.unmount()

    const second = open()
    await screen.findByText("0 logs")
    expect(logsApi.fetchLogs).toHaveBeenCalledTimes(1)
    second.unmount()

    // E.g. a tag renamed in Settings, where Logs isn't on screen
    await queryClient.invalidateQueries({ queryKey: fetchLogsQueryOptions().queryKey })
    open()
    await vi.waitFor(() => expect(logsApi.fetchLogs).toHaveBeenCalledTimes(2))
  })
})
