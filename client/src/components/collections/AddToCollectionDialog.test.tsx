// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from "vitest"
import { screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { createTestQueryClient, renderWithProviders } from "@/test/render"
import { AddToCollectionDialog } from "./AddToCollectionDialog"
import * as collectionsApi from "@/api/collections"
import type { CollectionSummary, Log } from "@/types/mainTypes"

vi.mock("@/api/collections")

const LOG_ID = "log-1"

const makeLog = (collectionIds: string[] = []): Log => ({
  id: LOG_ID,
  status: "completed",
  rating: 80,
  notes: "",
  logged_at: "2026-01-01T00:00:00Z",
  entries: [],
  entryCount: 0,
  tags: [],
  collectionIds,
  media: {
    id: "media-1",
    title: "DAMN.",
    creator: "Kendrick Lamar",
    year: 2017,
    mediaType: { name: "music" },
  } as Log["media"],
})

const makeCollection = (over: Partial<CollectionSummary> = {}): CollectionSummary => ({
  id: "c-fav",
  name: "Favorites",
  description: null,
  ranked: false,
  count: 2,
  updated_at: "2026-01-01T00:00:00Z",
  covers: [],
  ...over,
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function renderDialog(log: Log, collections: CollectionSummary[], withLogsCache: boolean) {
  const queryClient = createTestQueryClient()
  queryClient.setQueryData(["collections"], collections)
  if (withLogsCache) queryClient.setQueryData(["logs"], [log])
  return renderWithProviders(
    <AddToCollectionDialog log={log} open onOpenChange={() => {}} />,
    { queryClient }
  )
}

describe("AddToCollectionDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(collectionsApi.fetchCollections).mockResolvedValue([makeCollection()])
    vi.mocked(collectionsApi.addCollectionItem).mockResolvedValue({ collectionId: "c-fav", logId: LOG_ID, position: 0 })
    vi.mocked(collectionsApi.removeCollectionItem).mockResolvedValue()
  })

  it("ticks the box and bumps the count immediately when the log is in the logs cache", async () => {
    const user = userEvent.setup()
    const pending = deferred<{ collectionId: string; logId: string; position: number }>()
    vi.mocked(collectionsApi.addCollectionItem).mockReturnValue(pending.promise)

    renderDialog(makeLog(), [makeCollection()], true)

    const box = await screen.findByRole("checkbox", { name: "Include in Favorites" })
    expect(box).not.toBeChecked()
    expect(screen.getByText("2 items")).toBeInTheDocument()

    await user.click(box)

    await waitFor(() => expect(box).toBeChecked())
    expect(screen.getByText("3 items")).toBeInTheDocument()

    pending.resolve({ collectionId: "c-fav", logId: LOG_ID, position: 0 })
  })

  it("ticks the box and bumps the count immediately when the log is not in the logs cache", async () => {
    const user = userEvent.setup()
    const pending = deferred<{ collectionId: string; logId: string; position: number }>()
    vi.mocked(collectionsApi.addCollectionItem).mockReturnValue(pending.promise)

    renderDialog(makeLog(), [makeCollection()], false)

    const box = await screen.findByRole("checkbox", { name: "Include in Favorites" })
    expect(box).not.toBeChecked()

    await user.click(box)

    await waitFor(() => expect(box).toBeChecked())
    expect(screen.getByText("3 items")).toBeInTheDocument()

    pending.resolve({ collectionId: "c-fav", logId: LOG_ID, position: 0 })
  })

  it("rolls the box and count back and shows the error when the toggle fails", async () => {
    const user = userEvent.setup()
    vi.mocked(collectionsApi.addCollectionItem).mockRejectedValue(new Error("nope"))

    renderDialog(makeLog(), [makeCollection()], true)

    const box = await screen.findByRole("checkbox", { name: "Include in Favorites" })
    await user.click(box)

    expect(await screen.findByText("nope")).toBeInTheDocument()
    await waitFor(() => expect(box).not.toBeChecked())
    expect(screen.getByText("2 items")).toBeInTheDocument()
  })

  it("adds a newly created collection checked immediately", async () => {
    const user = userEvent.setup()
    const state: CollectionSummary[] = []
    vi.mocked(collectionsApi.fetchCollections).mockImplementation(async () => [...state])
    vi.mocked(collectionsApi.createCollection).mockImplementation(async ({ name }) => {
      const created = {
        id: "c-new",
        name,
        description: null,
        ranked: false,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
        items: [],
      }
      state.push({ ...created, count: 0, covers: [] })
      return created
    })

    renderDialog(makeLog(), [makeCollection()], false)

    await user.type(await screen.findByLabelText("New collection name"), "New List")
    await user.click(screen.getByRole("button", { name: "Create" }))

    const box = await screen.findByRole("checkbox", { name: "Include in New List" })
    await waitFor(() => expect(box).toBeChecked())
    expect(collectionsApi.addCollectionItem).toHaveBeenCalledWith("c-new", LOG_ID)
  })
})
