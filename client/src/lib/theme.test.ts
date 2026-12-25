// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach } from "vitest"
import { applyTheme, THEME_COLOR_DARK, THEME_COLOR_LIGHT } from "./theme"

describe("applyTheme theme-color meta sync", () => {
  let meta: HTMLMetaElement

  beforeEach(() => {
    meta = document.createElement("meta")
    meta.name = "theme-color"
    meta.content = THEME_COLOR_LIGHT
    document.head.appendChild(meta)
    document.documentElement.classList.remove("dark")
  })

  afterEach(() => {
    meta.remove()
    document.documentElement.classList.remove("dark")
  })

  it("sets meta[name='theme-color'] to dark color when applying dark theme", () => {
    applyTheme("dark")
    expect(document.documentElement.classList.contains("dark")).toBe(true)
    expect(meta.getAttribute("content")).toBe(THEME_COLOR_DARK)
    expect(THEME_COLOR_DARK).toBe("#171411")
  })

  it("sets meta[name='theme-color'] to light color when applying light theme", () => {
    applyTheme("dark")
    applyTheme("light")
    expect(document.documentElement.classList.contains("dark")).toBe(false)
    expect(meta.getAttribute("content")).toBe(THEME_COLOR_LIGHT)
    expect(THEME_COLOR_LIGHT).toBe("#ebe3d5")
  })

  it("handles missing meta[name='theme-color'] gracefully", () => {
    meta.remove()
    expect(() => applyTheme("dark")).not.toThrow()
    expect(() => applyTheme("light")).not.toThrow()
  })
})
