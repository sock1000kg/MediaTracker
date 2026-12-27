import { promises as dnsPromises } from "node:dns"
import { jest } from "@jest/globals"
import type { NextFunction, Request, Response } from "express"
import { AppError } from "@/api/domain/error.js"
import { proxyMediaImage } from "@/api/controllers/mediaController.js"
import { fetchProxiedImage, isAllowedImageUrl, type DnsLookupFn } from "@/services/imageProxyService.js"

const publicLookup: DnsLookupFn = jest.fn(async () => [{ address: "93.184.216.34", family: 4 }]) as unknown as DnsLookupFn

function mockRes(): {
    res: Response
    headers: Record<string, string>
    statusCode: number
    body: unknown
} {
    const state = {
        headers: {} as Record<string, string>,
        statusCode: 0,
        body: undefined as unknown,
    }
    const res = {
        setHeader: jest.fn((key: string, val: string) => {
            state.headers[key.toLowerCase()] = val
            return res
        }),
        status: jest.fn((code: number) => {
            state.statusCode = code
            return res
        }),
        send: jest.fn((payload: unknown) => {
            state.body = payload
            return res
        }),
    } as unknown as Response
    return { res, ...state, get headers() { return state.headers }, get statusCode() { return state.statusCode }, get body() { return state.body } }
}

describe("isAllowedImageUrl", () => {
    it.each([
        "https://image.tmdb.org/t/p/w500/abc.jpg",
        "https://covers.openlibrary.org/b/id/12345-M.jpg",
        "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1.png",
        "https://media.rawg.io/media/games/abc.jpg",
        "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/123/library_600x900.jpg",
        "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/123/header.jpg",
        "https://cdn.cloudflare.steamstatic.com/steam/apps/123/header.jpg",
        "https://steamcdn-a.akamaihd.net/steam/apps/123/header.jpg",
        "https://coverartarchive.org/release-group/abc/front-250",
        "https://archive.org/download/item/cover.jpg",
        "https://ia801234.us.archive.org/12/items/mbid-abc/cover.jpg",
        "https://ia600100.ca.archive.org/12/items/mbid-abc/cover.jpg",
        "https://dn790001.us.archive.org/12/items/mbid-abc/cover.jpg",
        "https://cf.geekdo-images.com/xyz/pic123.jpg",
        "https://cdn.myanimelist.net/images/anime/1/1.jpg",
        "https://images-na.ssl-images-amazon.com/images/I/abc.jpg",
        "https://i.gr-assets.com/images/S/compressed.photo.goodreads.com/books/1/1.jpg",
    ])("allows %s", (url) => {
        expect(isAllowedImageUrl(url)).not.toBeNull()
    })

    it.each([
        "http://image.tmdb.org/t/p/w500/abc.jpg",
        "https://localhost/secret.png",
        "https://127.0.0.1/secret.png",
        "https://169.254.169.254/latest/meta-data/",
        "https://evil.example.com/image.jpg",
        "https://evilarchive.org/image.jpg",
        "https://evil.archive.org/image.jpg",
        "https://a.b.archive.org/image.jpg",
        "https://foo.bar.us.archive.org/image.jpg",
        "https://user:pass@image.tmdb.org/t/p/w500/abc.jpg",
        "https://image.tmdb.org:8443/t/p/w500/abc.jpg",
        "not-a-url",
        "",
    ])("rejects %s", (url) => {
        expect(isAllowedImageUrl(url)).toBeNull()
    })
})

describe("fetchProxiedImage", () => {
    it("returns buffer and contentType for valid image/jpeg", async () => {
        const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0])
        const fakeFetch = jest.fn(async () => new Response(bytes, {
            status: 200,
            headers: { "content-type": "image/jpeg; charset=binary" },
        })) as unknown as typeof fetch

        const result = await fetchProxiedImage("https://image.tmdb.org/t/p/w500/test.jpg", fakeFetch, publicLookup)
        expect(result.contentType).toBe("image/jpeg")
        expect(result.buffer.equals(bytes)).toBe(true)
        const fetchCalls = (fakeFetch as unknown as jest.Mock).mock.calls
        const init = fetchCalls[0][1] as RequestInit
        expect((init.headers as Record<string, string>)["User-Agent"]).toMatch(/^MediaTracker\//)
        expect((init.headers as Record<string, string>)["Accept"]).toBe("image/*")
    })

    it("upgrades http://archive.org redirects to https://", async () => {
        const jpgBytes = Buffer.from([0xff, 0xd8, 0xff])
        const fakeFetch = jest.fn<typeof fetch>()
            .mockResolvedValueOnce(new Response(null, {
                status: 307,
                headers: { location: "http://archive.org/download/mbid-123/cover.jpg" },
            }))
            .mockResolvedValueOnce(new Response(jpgBytes, {
                status: 200,
                headers: { "content-type": "image/jpeg" },
            }))

        const result = await fetchProxiedImage(
            "https://coverartarchive.org/release-group/123/front-250",
            fakeFetch,
            publicLookup,
        )
        expect(result.contentType).toBe("image/jpeg")
        expect(fakeFetch).toHaveBeenCalledTimes(2)
        expect((fakeFetch as jest.Mock).mock.calls[1][0]).toBe("https://archive.org/download/mbid-123/cover.jpg")
    })

    it.each([
        ["127.0.0.1", 4],
        ["10.0.0.1", 4],
        ["192.168.1.5", 4],
        ["172.16.0.1", 4],
        ["169.254.169.254", 4],
        ["100.64.0.1", 4],
        ["224.0.0.1", 4],
        ["::1", 6],
        ["fc00::1", 6],
        ["fe80::1", 6],
        ["::ffff:127.0.0.1", 6],
    ])("rejects DNS resolution to private/non-public IP %s with 400", async (address, family) => {
        const privateLookup: DnsLookupFn = jest.fn(async () => [{ address, family }]) as unknown as DnsLookupFn
        const fakeFetch = jest.fn() as unknown as typeof fetch

        await expect(
            fetchProxiedImage("https://image.tmdb.org/t/p/w500/test.jpg", fakeFetch, privateLookup),
        ).rejects.toMatchObject({ status: 400 })
        expect(fakeFetch).not.toHaveBeenCalled()
    })

    it("follows a redirect to an allowlisted host", async () => {
        const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47])
        const fakeFetch = jest.fn<typeof fetch>()
            .mockResolvedValueOnce(new Response(null, {
                status: 302,
                headers: { location: "https://ia801234.us.archive.org/1/items/cover.png" },
            }))
            .mockResolvedValueOnce(new Response(pngBytes, {
                status: 200,
                headers: { "content-type": "image/png" },
            }))

        const result = await fetchProxiedImage("https://coverartarchive.org/release-group/1/front-250", fakeFetch, publicLookup)
        expect(result.contentType).toBe("image/png")
        expect(result.buffer.equals(pngBytes)).toBe(true)
        expect(fakeFetch).toHaveBeenCalledTimes(2)
    })

    it("rejects a redirect to a disallowed host with 400", async () => {
        const fakeFetch = jest.fn(async () => new Response(null, {
            status: 302,
            headers: { location: "https://evil.example.com/payload.png" },
        })) as unknown as typeof fetch

        await expect(
            fetchProxiedImage("https://coverartarchive.org/release-group/1/front-250", fakeFetch, publicLookup),
        ).rejects.toMatchObject({ status: 400 })
    })

    it("rejects image/svg+xml and text/html with 502", async () => {
        const svgFetch = jest.fn(async () => new Response("<svg/>", {
            status: 200,
            headers: { "content-type": "image/svg+xml" },
        })) as unknown as typeof fetch
        await expect(
            fetchProxiedImage("https://image.tmdb.org/a.svg", svgFetch, publicLookup),
        ).rejects.toMatchObject({ status: 502 })

        const htmlFetch = jest.fn(async () => new Response("<html></html>", {
            status: 200,
            headers: { "content-type": "text/html" },
        })) as unknown as typeof fetch
        await expect(
            fetchProxiedImage("https://image.tmdb.org/a.html", htmlFetch, publicLookup),
        ).rejects.toMatchObject({ status: 502 })
    })

    it("cancels unread response bodies on redirects and early rejections", async () => {
        const cancelRedirect = jest.fn(async () => undefined)
        const redirectRes = {
            status: 302,
            ok: false,
            headers: new Headers({ location: "https://evil.example.com/x.png" }),
            body: { cancel: cancelRedirect },
        } as unknown as Response
        await expect(
            fetchProxiedImage("https://coverartarchive.org/r/1/front", jest.fn(async () => redirectRes) as unknown as typeof fetch, publicLookup),
        ).rejects.toMatchObject({ status: 400 })
        expect(cancelRedirect).toHaveBeenCalledTimes(1)

        const cancelBadMime = jest.fn(async () => undefined)
        const badMimeRes = {
            status: 200,
            ok: true,
            headers: new Headers({ "content-type": "text/html" }),
            body: { cancel: cancelBadMime },
        } as unknown as Response
        await expect(
            fetchProxiedImage("https://image.tmdb.org/a.html", jest.fn(async () => badMimeRes) as unknown as typeof fetch, publicLookup),
        ).rejects.toMatchObject({ status: 502 })
        expect(cancelBadMime).toHaveBeenCalledTimes(1)

        const cancelOversized = jest.fn(async () => undefined)
        const oversizedRes = {
            status: 200,
            ok: true,
            headers: new Headers({
                "content-type": "image/jpeg",
                "content-length": String(5 * 1024 * 1024 + 1),
            }),
            body: { cancel: cancelOversized },
        } as unknown as Response
        await expect(
            fetchProxiedImage("https://image.tmdb.org/big.jpg", jest.fn(async () => oversizedRes) as unknown as typeof fetch, publicLookup),
        ).rejects.toMatchObject({ status: 413 })
        expect(cancelOversized).toHaveBeenCalledTimes(1)
    })

    it("rejects payloads over 5 MB with 413", async () => {
        const headerTooLarge = jest.fn(async () => new Response(Buffer.from("x"), {
            status: 200,
            headers: {
                "content-type": "image/jpeg",
                "content-length": String(5 * 1024 * 1024 + 1),
            },
        })) as unknown as typeof fetch
        await expect(
            fetchProxiedImage("https://image.tmdb.org/huge.jpg", headerTooLarge, publicLookup),
        ).rejects.toMatchObject({ status: 413 })

        const streamTooLarge = jest.fn(async () => new Response(
            new Uint8Array(5 * 1024 * 1024 + 1),
            {
                status: 200,
                headers: { "content-type": "image/png" },
            },
        )) as unknown as typeof fetch
        await expect(
            fetchProxiedImage("https://image.tmdb.org/huge-stream.png", streamTooLarge, publicLookup),
        ).rejects.toMatchObject({ status: 413 })
    })
})

describe("proxyMediaImage controller", () => {
    const originalFetch = globalThis.fetch

    afterEach(() => {
        globalThis.fetch = originalFetch
        jest.restoreAllMocks()
    })

    it("requires authentication", async () => {
        const req = { query: { url: "https://image.tmdb.org/t/p/w500/a.jpg" } } as unknown as Request
        const { res } = mockRes()
        const next = jest.fn() as unknown as NextFunction

        await proxyMediaImage(req, res, next)
        expect(next).toHaveBeenCalledTimes(1)
        const err = (next as jest.Mock).mock.calls[0][0] as AppError
        expect(err).toBeInstanceOf(AppError)
        expect(err.status).toBe(401)
    })

    it("rejects missing url query parameter with 400", async () => {
        const req = { userId: "user-1", query: {} } as unknown as Request
        const { res } = mockRes()
        const next = jest.fn() as unknown as NextFunction

        await proxyMediaImage(req, res, next)
        expect(next).toHaveBeenCalledTimes(1)
        const err = (next as jest.Mock).mock.calls[0][0] as AppError
        expect(err).toBeInstanceOf(AppError)
        expect(err.status).toBe(400)
    })

    it("sends proxied image with safe cache and nosniff headers", async () => {
        jest.spyOn(dnsPromises, "lookup").mockResolvedValue([{ address: "93.184.216.34", family: 4 }] as never)
        const bytes = Buffer.from([1, 2, 3, 4])
        globalThis.fetch = jest.fn(async () => new Response(bytes, {
            status: 200,
            headers: { "content-type": "image/webp" },
        })) as unknown as typeof fetch

        const req = {
            userId: "user-1",
            query: { url: "https://image.tmdb.org/t/p/w500/a.webp" },
        } as unknown as Request
        const r = mockRes()
        const next = jest.fn() as unknown as NextFunction

        await proxyMediaImage(req, r.res, next)
        expect(next).not.toHaveBeenCalled()
        expect(r.statusCode).toBe(200)
        expect(r.headers["content-type"]).toBe("image/webp")
        expect(r.headers["cache-control"]).toBe("private, max-age=86400")
        expect(r.headers["x-content-type-options"]).toBe("nosniff")
        expect(Buffer.isBuffer(r.body)).toBe(true)
        expect((r.body as Buffer).equals(bytes)).toBe(true)
    })
})
