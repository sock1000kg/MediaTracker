// jest.unit.setup.ts
import '@/env.js'

// Guarantee unit tests never silently hit a running local Postgres instance
process.env.DATABASE_URL = 'postgresql://invalid:invalid@127.0.0.1:1/unit_tests_must_not_hit_db'

// Tests never reach real providers: an unmocked request fails at once instead of hitting the
// provider (and risking a ban) or hanging on a slow network. Mock fetch or the service instead.
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"])
const realFetch = globalThis.fetch
const blockedRequests: string[] = []
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input.toString())
    if (!LOCAL_HOSTS.has(url.hostname)) {
        blockedRequests.push(url.origin + url.pathname)
        throw new Error(`Test tried to reach ${url.origin}. Mock the request instead.`)
    }
    return realFetch(input, init)
}) as typeof fetch

afterAll(async () => {
    // Code that swallows request errors would otherwise hide a missing mock
    if (blockedRequests.length > 0) {
        throw new Error(`Tests tried to reach real providers:\n${[...new Set(blockedRequests)].join("\n")}`)
    }
    try {
        const { getQueue, resetQueueForTests } = await import('@/queue/index.js')
        await getQueue().close().catch(() => undefined)
        resetQueueForTests()
    } catch { /* ignore */ }
})
