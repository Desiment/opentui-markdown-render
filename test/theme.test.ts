import { describe, expect, test } from "bun:test"
import { RGBA } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { defaultTheme, deriveFindTheme, generateSyntax, loadTheme, mergeTheme, mixColors, resolveFindTheme, resolveTheme } from "../src/theme"
import { bundledThemeNames } from "../src/theme/load"
import { defaultHeadingStyles } from "../src/headings"
import type { Theme } from "../src/theme"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

async function inspectSyntax(theme: Theme, inspect: (syntax: ReturnType<typeof generateSyntax>) => void) {
  const setup = await createTestRenderer({ width: 1, height: 1 })
  const syntax = generateSyntax(theme, defaultHeadingStyles, theme.text.base, setup.renderer.nativeScene)
  try {
    inspect(syntax)
  } finally {
    syntax.destroy()
    setup.renderer.destroy()
  }
}

describe("theme resolution", () => {
  test("loads complete repository themes from the themes directory", () => {
    expect(bundledThemeNames).toEqual(["light"])
    for (const name of ["light", "dark", "solarized-light", "solarized-dark"] as const) {
      expect(loadTheme(name)).toBeDefined()
    }
    const theme = loadTheme("dark")
    expect(theme?.mode).toBe("dark")
    expect(theme?.markdown?.heading1).toBe("#58a6ff")
    expect(theme?.syntax?.keyword).toBe("#ff7b72")
  })

  test("parses the complete commented example theme", () => {
    const theme = loadTheme("example")
    expect(theme?.statusline?.background).toBe("#161b22")
    expect(theme?.diff?.background?.added).toBe("#12261e")
  })

  test("prefers a user theme with the same name", () => {
    const xdg = mkdtempSync(path.join(tmpdir(), "otmd-themes-"))
    const directory = path.join(xdg, "otmd", "themes")
    mkdirSync(directory, { recursive: true })
    writeFileSync(path.join(directory, "dark.jsonc"), `{ "mode": "dark", "accent": "#123456" }`)
    expect(loadTheme("dark", { XDG_CONFIG_HOME: xdg, HOME: xdg })).toMatchObject({ mode: "dark", accent: "#123456" })
  })

  test("finds the shipped light theme relative to the built library entrypoint", () => {
    const root = path.resolve(import.meta.dir, "..")
    const environment = { XDG_CONFIG_HOME: path.join(root, "missing-theme-home") }
    expect(loadTheme("light", environment, path.join(root, "dist"))?.accent).toBe("#0969da")
  })

  test("merges a partial override over the bundled default for the mode", () => {
    const theme = resolveTheme({ mode: "light", override: { markdown: { heading: "#123456" } } })
    expect(theme.mode).toBe("light")
    expect(theme.markdown.heading.toInts()).toEqual([18, 52, 86, 255])
    expect(theme.markdown.text).toEqual(defaultTheme("light").markdown.text)
  })

  test("uses the override mode when the setting is auto", () => {
    const theme = mergeTheme(defaultTheme("dark"), { mode: "light" })
    expect(theme.mode).toBe("light")
  })

  test("presets define find colours and host overrides merge over them", () => {
    for (const preset of ["light", "dark", "solarized-light", "solarized-dark"] as const) {
      expect(defaultTheme(preset).find).toBeDefined()
    }
    const merged = mergeTheme(defaultTheme("dark"), { find: { match: "#112233", active: "#445566" } })
    expect(merged.find?.match.toInts()).toEqual([17, 34, 51, 255])
    expect(merged.find?.active.toInts()).toEqual([68, 85, 102, 255])
  })

  test("a hand-built theme without find colours derives them from accent and surface", () => {
    const { find: _omitted, ...handBuilt } = defaultTheme("dark")
    const derived = deriveFindTheme(handBuilt)
    expect(derived.match).toEqual(mixColors(handBuilt.accent, handBuilt.background.base, 0.24))
    expect(derived.active).toEqual(mixColors(handBuilt.accent, handBuilt.background.base, 0.46))
    expect(resolveFindTheme(handBuilt)).toEqual(derived)
    expect(resolveFindTheme(defaultTheme("dark"))).toEqual(defaultTheme("dark").find!)
  })

  test("accent and background overrides recompute preset find colours unless overridden", () => {
    const red = RGBA.fromHex("#ff0000")
    const accented = resolveTheme({ mode: "dark", override: { accent: "#ff0000" } })
    expect(accented.find?.match).toEqual(mixColors(red, accented.background.base, 0.24))
    expect(accented.find?.active).toEqual(mixColors(red, accented.background.base, 0.46))

    const background = RGBA.fromHex("#000000")
    const surfaced = resolveTheme({ mode: "light", override: { background: { base: "#000000" } } })
    expect(surfaced.find?.match).toEqual(mixColors(surfaced.accent, background, 0.2))
    expect(surfaced.find?.active).toEqual(mixColors(surfaced.accent, background, 0.38))

    const explicit = resolveTheme({ mode: "dark", override: { accent: "#ff0000", find: { match: "#112233" } } })
    expect(explicit.find?.match.toInts()).toEqual([17, 34, 51, 255])
    expect(explicit.find?.active).toEqual(mixColors(red, explicit.background.base, 0.46))

    const custom = mergeTheme({
      ...defaultTheme("dark"),
      find: { match: RGBA.fromHex("#010203"), active: RGBA.fromHex("#040506") },
    }, { accent: "#ff0000" })
    expect(custom.find?.match.toInts()).toEqual([1, 2, 3, 255])
    expect(custom.find?.active.toInts()).toEqual([4, 5, 6, 255])

    const chained = resolveTheme({ mode: "dark", override: { accent: "#00ff00" } })
    const merged = mergeTheme(accented, { accent: "#00ff00" })
    expect(merged.find).toEqual(chained.find)
  })

  test("colours list markers as body text", async () => {
    for (const mode of ["light", "dark"] as const) {
      await inspectSyntax(defaultTheme(mode), (syntax) => {
        const text = syntax.getStyle("default")?.fg
        expect(syntax.getStyle("markup.list")?.fg).toEqual(text)
        expect(syntax.getStyle("markup.list.enumeration")?.fg).toEqual(text)
      })
    }
  })
})

describe("heading colours", () => {
  test("light headings 4–6 stay distinct from muted body text", () => {
    const theme = defaultTheme("light")
    expect(theme.markdown.headingLevels[3]?.toInts()).toEqual([111, 66, 193, 255])
    expect(theme.markdown.headingLevels[4]?.toInts()).toEqual([61, 68, 77, 255])
    expect(theme.markdown.headingLevels[5]?.toInts()).toEqual([61, 68, 77, 255])
    expect(theme.border.base.toInts()).toEqual([140, 149, 159, 255])
  })

  test("every level has a colour of its own", () => {
    const theme = defaultTheme("dark")
    expect(theme.markdown.headingLevels).toHaveLength(6)
    expect(theme.markdown.headingLevels[0]).toEqual(theme.accent)
    expect(theme.markdown.headingLevels[1]).toEqual(theme.markdown.heading)
  })

  test("a colour for a single level only changes that level", () => {
    const theme = resolveTheme({ mode: "dark", override: { markdown: { heading3: "#123456" } } })
    expect(theme.markdown.headingLevels[2]?.toInts()).toEqual([18, 52, 86, 255])
    expect(theme.markdown.headingLevels[1]).toEqual(defaultTheme("dark").markdown.headingLevels[1])
  })

  test("the base heading colour applies to every level", () => {
    // A theme that only knows one heading colour keeps working: it is the
    // colour of every level that has no colour of its own.
    const theme = resolveTheme({ mode: "dark", override: { markdown: { heading: "#123456" } } })
    for (const level of theme.markdown.headingLevels) {
      expect(level.toInts()).toEqual([18, 52, 86, 255])
    }
  })

  test("the syntax styles follow the levels", async () => {
    const theme = defaultTheme("dark")
    await inspectSyntax(theme, (syntax) => {
      expect(syntax.getStyle("markup.heading.1")?.fg).toEqual(theme.markdown.headingLevels[0])
      expect(syntax.getStyle("markup.heading.2")?.fg).toEqual(theme.markdown.headingLevels[1])
      expect(syntax.getStyle("markup.heading.6")?.fg).toEqual(theme.markdown.headingLevels[5])
    })
  })
})

describe("solarized presets", () => {
  test("all built-in colours, including status line and diff, belong to the same 16 swatches", () => {
    for (const preset of ["solarized-light", "solarized-dark"] as const) {
      const theme = resolveTheme({ mode: preset })
      const swatches = theme.palette!.map((color) => color.toInts().join(","))
      expect(new Set(swatches).size).toBe(16)
      const check = (value: unknown): void => {
        if (value instanceof RGBA) {
          expect(swatches).toContain(value.toInts().join(","))
        } else if (value && typeof value === "object") {
          for (const child of Object.values(value)) check(child)
        }
      }
      check(theme)
      expect(theme.find).toBeDefined()
      expect(new Set(theme.markdown.headingLevels.map((color) => color.toInts().join(","))).size).toBe(1)
    }
  })

  test("each preset has its own surface and semantic light/dark mode", async () => {
    expect(defaultTheme("solarized-light").mode).toBe("light")
    expect(defaultTheme("solarized-light").background.base.toInts()).toEqual([253, 246, 227, 255])
    expect(defaultTheme("solarized-dark").mode).toBe("dark")
    expect(defaultTheme("solarized-dark").background.base.toInts()).toEqual([0, 43, 54, 255])
    for (const preset of ["solarized-light", "solarized-dark"] as const) {
      const theme = defaultTheme(preset)
      expect(theme.markdown.headingLevels).toHaveLength(6)
      expect(theme.markdown.headingLevels[0]).toEqual(theme.accent)
      await inspectSyntax(theme, (syntax) => {
        expect(syntax.getStyle("markup.heading.4")?.fg).toEqual(theme.markdown.headingLevels[3])
      })
    }
  })

  test("overrides merge over the selected solarized palette", () => {
    const theme = resolveTheme({ mode: "dark", override: { mode: "solarized-light", markdown: { heading4: "#123456" } } })
    expect(theme.mode).toBe("light")
    expect(theme.background.base).toEqual(defaultTheme("solarized-light").background.base)
    expect(theme.markdown.headingLevels[3]?.toInts()).toEqual([18, 52, 86, 255])
    expect(theme.markdown.headingLevels[2]).toEqual(defaultTheme("solarized-light").markdown.headingLevels[2])
  })
})
