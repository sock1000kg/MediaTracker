/**
 * Authenticated cover image proxy for client-side Canvas PNG exports.
 *
 * Flow: validate HTTPS allowlist -> resolve DNS and reject non-public IPs ->
 * schedule through provider rate limiter -> follow up to 3 validated redirects
 * (upgrading http://archive.org redirects to https) -> enforce image/* (no SVG)
 * and a 5 MB streaming cap.
 */
import { promises as dnsPromises } from "node:dns"
import { isIP } from "node:net"
import { AppError } from "@/api/domain/error.js"
import { PROVIDER_REGISTRY } from "@/providers/registry.js"
import { RateLimiter } from "@/services/search/rateLimiter.js"
import { createUserAgentHeader } from "@/utilities.js"

const MAX_IMAGE_BYTES = 5 * 1024 * 1024 // 5 MB
const MAX_REDIRECTS = 3
const FETCH_TIMEOUT_MS = 8000

const ARCHIVE_SUBDOMAIN_RE = /^(?:ia\d+\.(?:us|ca)|[a-z0-9-]+\.us)\.archive\.org$/

const ALLOWED_IMAGE_HOSTS = new Set([
    "image.tmdb.org",
    "covers.openlibrary.org",
    "s4.anilist.co",
    "media.rawg.io",
    "shared.akamai.steamstatic.com",
    "shared.fastly.steamstatic.com",
    "cdn.cloudflare.steamstatic.com",
    "steamcdn-a.akamaihd.net",
    "coverartarchive.org",
    "archive.org",
    "cf.geekdo-images.com",
    "cdn.myanimelist.net",
    "images-na.ssl-images-amazon.com",
    "i.gr-assets.com",
])

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

const defaultProxyLimiter = new RateLimiter(250) // 4 req/s for unmapped hosts

const HOST_LIMITERS: Record<string, RateLimiter | null> = {
    "covers.openlibrary.org": PROVIDER_REGISTRY.openlibrary.limiter,
    "s4.anilist.co": PROVIDER_REGISTRY.anilist.limiter,
    "image.tmdb.org": PROVIDER_REGISTRY.tmdb.limiter,
    "media.rawg.io": PROVIDER_REGISTRY.rawg.limiter,
    "shared.akamai.steamstatic.com": PROVIDER_REGISTRY.steam.limiter,
    "shared.fastly.steamstatic.com": PROVIDER_REGISTRY.steam.limiter,
    "cdn.cloudflare.steamstatic.com": PROVIDER_REGISTRY.steam.limiter,
    "steamcdn-a.akamaihd.net": PROVIDER_REGISTRY.steam.limiter,
    "cf.geekdo-images.com": PROVIDER_REGISTRY.bgg.limiter,
}

function getLimiterForHost(hostname: string): RateLimiter {
    const key = hostname.toLowerCase()
    return HOST_LIMITERS[key] ?? defaultProxyLimiter
}

function getUserAgent(): string {
    const uaInit = createUserAgentHeader()
    const headers = uaInit.headers as Record<string, string> | undefined
    return headers?.["User-Agent"] || "MediaTracker/dev"
}

export type DnsLookupFn = (
    hostname: string,
    options: { all: true },
) => Promise<Array<{ address: string; family: number }>>

const defaultLookup: DnsLookupFn = (hostname, options) => dnsPromises.lookup(hostname, options)

function isPrivateIpv4(ip: string): boolean {
    const parts = ip.split(".")
    if (parts.length !== 4) return true
    const octets = parts.map((p) => Number(p))
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
    const [a, b] = octets
    if (a === 0) return true // 0.0.0.0/8
    if (a === 10) return true // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true // 100.64.0.0/10
    if (a === 127) return true // 127.0.0.0/8
    if (a === 169 && b === 254) return true // 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true // 172.16.0.0/12
    if (a === 192 && b === 168) return true // 192.168.0.0/16
    if (a >= 224) return true // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
    return false
}

function expandIpv6(ip: string): number[] | null {
    const zoneStripped = ip.split("%")[0].toLowerCase()
    const halves = zoneStripped.split("::")
    if (halves.length > 2) return null

    const parseGroup = (part: string): number[] | null => {
        if (!part) return []
        const tokens = part.split(":")
        const out: number[] = []
        for (const token of tokens) {
            if (token.includes(".")) {
                const v4Parts = token.split(".").map((p) => Number(p))
                if (v4Parts.length !== 4 || v4Parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
                    return null
                }
                out.push((v4Parts[0] << 8) | v4Parts[1])
                out.push((v4Parts[2] << 8) | v4Parts[3])
            } else {
                const val = Number.parseInt(token, 16)
                if (!Number.isFinite(val) || val < 0 || val > 0xffff) return null
                out.push(val)
            }
        }
        return out
    }

    const left = parseGroup(halves[0])
    if (!left) return null
    if (halves.length === 1) {
        return left.length === 8 ? left : null
    }
    const right = parseGroup(halves[1])
    if (!right) return null
    const missing = 8 - (left.length + right.length)
    if (missing < 1) return null
    return [...left, ...new Array<number>(missing).fill(0), ...right]
}

function isPrivateIp(address: string): boolean {
    const version = isIP(address)
    if (version === 4) {
        return isPrivateIpv4(address)
    }
    if (version === 6) {
        const groups = expandIpv6(address)
        if (!groups) return true
        // :: (unspecified) and ::1 (loopback)
        const allZeroPrefix = groups.slice(0, 7).every((g) => g === 0)
        if (allZeroPrefix && (groups[7] === 0 || groups[7] === 1)) return true
        // IPv4-mapped ::ffff:0:0/96
        if (
            groups[0] === 0 &&
            groups[1] === 0 &&
            groups[2] === 0 &&
            groups[3] === 0 &&
            groups[4] === 0 &&
            groups[5] === 0xffff
        ) {
            const a = (groups[6] >> 8) & 0xff
            const b = groups[6] & 0xff
            const c = (groups[7] >> 8) & 0xff
            const d = groups[7] & 0xff
            return isPrivateIpv4(`${a}.${b}.${c}.${d}`)
        }
        const first = groups[0]
        if ((first & 0xfe00) === 0xfc00) return true // fc00::/7
        if ((first & 0xffc0) === 0xfe80) return true // fe80::/10
        if ((first & 0xff00) === 0xff00) return true // ff00::/8
        return false
    }
    return true
}

export async function assertPublicHost(
    hostname: string,
    lookupImpl: DnsLookupFn = defaultLookup,
): Promise<void> {
    let records: Array<{ address: string; family: number }>
    try {
        records = await lookupImpl(hostname, { all: true })
    } catch (err) {
        throw new AppError("Failed to fetch image", 502, { cause: err })
    }
    if (!records || records.length === 0) {
        throw new AppError("Image host not allowed", 400)
    }
    for (const record of records) {
        if (isPrivateIp(record.address)) {
            throw new AppError("Image host not allowed", 400)
        }
    }
}

export function isAllowedImageUrl(rawUrl: string): URL | null {
    let parsed: URL
    try {
        parsed = new URL(rawUrl)
    } catch {
        return null
    }

    if (parsed.protocol !== "https:") return null
    if (parsed.username || parsed.password) return null
    if (parsed.port !== "") return null

    const hostname = parsed.hostname.toLowerCase()
    if (!hostname) return null

    const isExactMatch = ALLOWED_IMAGE_HOSTS.has(hostname)
    const isArchiveSubdomain = ARCHIVE_SUBDOMAIN_RE.test(hostname)

    if (!isExactMatch && !isArchiveSubdomain) return null
    return parsed
}

async function cancelBody(res: Response): Promise<void> {
    await res.body?.cancel().catch(() => undefined)
}

async function readBodyWithLimit(res: Response, maxBytes: number): Promise<Buffer> {
    if (res.body && typeof res.body.getReader === "function") {
        const reader = res.body.getReader()
        const chunks: Uint8Array[] = []
        let total = 0
        try {
            while (true) {
                const { done, value } = await reader.read()
                if (done) break
                if (!value) continue
                total += value.byteLength
                if (total > maxBytes) {
                    await reader.cancel().catch(() => undefined)
                    throw new AppError("Image too large", 413)
                }
                chunks.push(value)
            }
        } finally {
            reader.releaseLock()
        }
        return Buffer.concat(chunks, total)
    }

    const arrayBuffer = await res.arrayBuffer()
    if (arrayBuffer.byteLength > maxBytes) {
        throw new AppError("Image too large", 413)
    }
    return Buffer.from(arrayBuffer)
}

export async function fetchProxiedImage(
    rawUrl: string,
    fetchImpl: typeof fetch = fetch,
    lookupImpl: DnsLookupFn = defaultLookup,
): Promise<{ buffer: Buffer; contentType: string }> {
    let currentUrl = isAllowedImageUrl(rawUrl)
    if (!currentUrl) {
        throw new AppError("Image host not allowed", 400)
    }

    let response: Response | null = null
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
        await assertPublicHost(currentUrl.hostname, lookupImpl)
        const limiter = getLimiterForHost(currentUrl.hostname)
        let res: Response
        try {
            res = await limiter.schedule(() =>
                fetchImpl(currentUrl!.toString(), {
                    redirect: "manual",
                    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
                    headers: {
                        "User-Agent": getUserAgent(),
                        Accept: "image/*",
                    },
                }),
            )
        } catch (err) {
            throw new AppError("Failed to fetch image", 502, { cause: err })
        }

        if (REDIRECT_STATUSES.has(res.status)) {
            const location = res.headers.get("location")
            await cancelBody(res)
            if (!location) {
                throw new AppError("Failed to fetch image", 502)
            }
            if (redirects >= MAX_REDIRECTS) {
                throw new AppError("Too many redirects", 502)
            }
            let parsedNext: URL
            try {
                parsedNext = new URL(location, currentUrl)
            } catch {
                throw new AppError("Image host not allowed", 400)
            }
            const nextHost = parsedNext.hostname.toLowerCase()
            if (
                parsedNext.protocol === "http:" &&
                (nextHost === "archive.org" || ARCHIVE_SUBDOMAIN_RE.test(nextHost))
            ) {
                parsedNext.protocol = "https:"
            }
            const nextUrl = isAllowedImageUrl(parsedNext.toString())
            if (!nextUrl) {
                throw new AppError("Image host not allowed", 400)
            }
            currentUrl = nextUrl
            continue
        }

        response = res
        break
    }

    if (!response || !response.ok) {
        if (response) await cancelBody(response)
        throw new AppError("Failed to fetch image", 502)
    }

    const rawContentType = response.headers.get("content-type") ?? ""
    const contentType = rawContentType.split(";")[0].trim().toLowerCase()
    if (!contentType.startsWith("image/") || contentType === "image/svg+xml") {
        await cancelBody(response)
        throw new AppError("Upstream did not return an image", 502)
    }

    const contentLengthHeader = response.headers.get("content-length")
    if (contentLengthHeader !== null) {
        const contentLength = Number(contentLengthHeader)
        if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_BYTES) {
            await cancelBody(response)
            throw new AppError("Image too large", 413)
        }
    }

    const buffer = await readBodyWithLimit(response, MAX_IMAGE_BYTES)
    return { buffer, contentType }
}
