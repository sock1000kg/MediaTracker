import request from "supertest"
import app from "@/app.js"

describe("Response compression", () => {
    it("wires compression middleware into app (sets Vary: Accept-Encoding)", async () => {
        const res = await request(app)
            .get("/config")
            .set("Accept-Encoding", "gzip")

        expect(res.status).toBe(200)
        expect(res.headers["vary"]).toMatch(/Accept-Encoding/i)
        // /config is under compression's 1KB default threshold, so it stays uncompressed
        expect(res.headers["content-encoding"]).toBeUndefined()
    })
})
