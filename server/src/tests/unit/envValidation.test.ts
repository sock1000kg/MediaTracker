import { jest } from "@jest/globals"
import type { NextFunction, Request, Response } from "express"
import { validateRequiredEnv } from "@/env.js"
import { CLEAR_COOKIE_OPTIONS, COOKIES_OPTIONS, logoutUser } from "@/api/controllers/authControllers.js"
import { authService } from "@/services/authService.js"

const FULL_ENV: NodeJS.ProcessEnv = {
    DATABASE_URL: "postgresql://user:pass@localhost:5432/db",
    JWT_KEY_SECRET: "jwt-secret",
    JWT_REFRESH_SECRET: "refresh-secret",
    API_KEY_SECRET: "api-key-secret",
}

function makeRes() {
    const res = {
        clearCookie: jest.fn(),
        status: jest.fn().mockReturnThis(),
        send: jest.fn().mockReturnThis(),
    } as unknown as Response
    return res
}

describe("validateRequiredEnv", () => {
    it("passes when all required variables are non-empty", () => {
        expect(() => validateRequiredEnv(FULL_ENV)).not.toThrow()
    })

    it("throws listing every missing variable", () => {
        expect(() => validateRequiredEnv({ DATABASE_URL: FULL_ENV.DATABASE_URL }))
            .toThrow("Missing required environment variables: JWT_KEY_SECRET, JWT_REFRESH_SECRET, API_KEY_SECRET")
    })

    it("treats blank/whitespace-only values as missing", () => {
        expect(() => validateRequiredEnv({ ...FULL_ENV, DATABASE_URL: "   ", API_KEY_SECRET: "" }))
            .toThrow("Missing required environment variables: DATABASE_URL, API_KEY_SECRET")
    })
})

describe("CLEAR_COOKIE_OPTIONS", () => {
    it("derives from COOKIES_OPTIONS without maxAge", () => {
        expect("maxAge" in CLEAR_COOKIE_OPTIONS).toBe(false)
        expect(CLEAR_COOKIE_OPTIONS).toEqual({
            httpOnly: COOKIES_OPTIONS.httpOnly,
            secure: COOKIES_OPTIONS.secure,
            sameSite: COOKIES_OPTIONS.sameSite,
            path: COOKIES_OPTIONS.path,
            domain: COOKIES_OPTIONS.domain,
        })
    })
})

describe("logoutUser", () => {
    afterEach(() => {
        jest.restoreAllMocks()
    })

    it("clears the refreshToken cookie using CLEAR_COOKIE_OPTIONS and returns 204", async () => {
        const logoutSpy = jest.spyOn(authService, "logout").mockResolvedValue(undefined)
        const req = { cookies: { refreshToken: "tok-123" } } as unknown as Request
        const res = makeRes()
        const next = jest.fn() as NextFunction

        await logoutUser(req, res, next)

        expect(logoutSpy).toHaveBeenCalledWith("tok-123")
        expect(res.clearCookie).toHaveBeenCalledWith("refreshToken", CLEAR_COOKIE_OPTIONS)
        expect(res.status).toHaveBeenCalledWith(204)
        expect(res.send).toHaveBeenCalled()
        expect(next).not.toHaveBeenCalled()
    })

    it("forwards errors from authService.logout to next(error)", async () => {
        const boom = new Error("db down")
        jest.spyOn(authService, "logout").mockRejectedValue(boom)
        const req = { cookies: { refreshToken: "tok-123" } } as unknown as Request
        const res = makeRes()
        const next = jest.fn() as NextFunction

        await logoutUser(req, res, next)

        expect(next).toHaveBeenCalledWith(boom)
        expect(res.clearCookie).not.toHaveBeenCalled()
    })
})
