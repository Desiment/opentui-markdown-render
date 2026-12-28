import { describe, expect, test } from "bun:test"
import { testRender, useRenderer } from "@opentui/solid"
import { createSignal } from "solid-js"
import { CodeRenderable, parseColor, TextAttributes, TextRenderable, type Renderable, type TextChunk } from "@opentui/core"
import { MarkdownRenderer } from "../src/app"
import { findDocumentText, parseDocument } from "../src/core"
import { MarkdownTableRenderable } from "../src/view/document-table"
import { defaultTheme, mergeTheme } from "../src/theme"
import { deriveFindTheme } from "../src/theme/colors"
import type { Theme } from "../src/theme"
import type { MarkdownConfig } from "../src/config"

const theme = mergeTheme(defaultTheme("dark"), { find: { match: "#113355", active: "#664422" } })
const match = parseColor("#113355").toInts()
const active = parseColor("#664422").toInts()
const base = defaultTheme("dark").background.base.toInts()

function spansOf(setup: Awaited<ReturnType<typeof testRender>>) {
  return setup.captureSpans().lines.flatMap((line) => line.spans)
}

function chunksOf(root: Renderable): TextChunk[] {
  const visit = (node: Renderable): TextChunk[] => [
    ...(node instanceof TextRenderable ? node.chunks : []),
    ...node.getChildren().flatMap(visit),
  ]
  return visit(root)
}

function codeBlocksOf(root: Renderable): CodeRenderable[] {
  const visit = (node: Renderable): CodeRenderable[] => [
    ...(node instanceof CodeRenderable ? [node] : []),
    ...node.getChildren().flatMap(visit),
  ]
  return visit(root)
}

async function render(
  source: string,
  find?: Parameters<typeof MarkdownRenderer>[0]["find"],
  options: { theme?: Theme; config?: MarkdownConfig; width?: number; height?: number; wait?: boolean } = {},
) {
  function Document() {
    return <MarkdownRenderer content={() => source} renderer={useRenderer()} theme={options.theme ?? theme}
      config={options.config} discoverConfig={false} find={find} />
  }
  const setup = await testRender(() => <Document />, { width: options.width ?? 60, height: options.height ?? 16 })
  await setup.renderOnce()
  if (options.wait) {
    await new Promise((resolve) => setTimeout(resolve, 350))
    await setup.renderOnce()
  }
  return setup
}

describe("find highlights in the renderer", () => {
  test("highlights exact match text while preserving styling and links", async () => {
    const source = [
      "Plain target here.",
      "",
      "**bold target** and *italic target*",
      "",
      "[link target](https://example.com)",
      "",
      "`target code`",
      "",
      "## Heading target",
      "",
      "- list target",
    ].join("\n")
    const setup = await render(source, { query: "target" })
    const spans = spansOf(setup)
    const highlighted = spans.filter((span) => span.bg.toInts().join(",") === match.join(","))
    expect(highlighted).toHaveLength(7)
    expect(highlighted.every((span) => span.text === "target")).toBe(true)

    expect(highlighted.some((span) => (span.attributes & TextAttributes.BOLD) !== 0)).toBe(true)
    expect(highlighted.some((span) => (span.attributes & TextAttributes.ITALIC) !== 0)).toBe(true)
    expect(highlighted.some((span) => span.fg.toInts().join(",") === theme.markdown.linkText.toInts().join(","))).toBe(true)
    expect(highlighted.some((span) => span.fg.toInts().join(",") === theme.markdown.code.toInts().join(","))).toBe(true)

    const linkChunks = chunksOf(setup.renderer.root).filter((chunk) => chunk.text === "target" && chunk.link?.url)
    expect(linkChunks.map((chunk) => chunk.link?.url)).toEqual(["https://example.com"])
    expect(linkChunks[0]?.bg?.toInts()).toEqual(match)
  })

  test("does not highlight synthetic link targets", async () => {
    const source = "[label](https://example.com) target"
    const setup = await render(source, { query: "target" })
    const spans = spansOf(setup)
    expect(spans.find((span) => span.text === "target")?.bg.toInts()).toEqual(match)
    expect(spans.some((span) => span.text.includes("example.com") && span.bg.toInts().join(",") === match.join(","))).toBe(false)
  })

  test("highlights literal block text", async () => {
    const setup = await render("<div>target</div>", { query: "target" })
    expect(spansOf(setup).find((span) => span.text === "target")?.bg.toInts()).toEqual(match)
  })

  test("uses the active colour only for the active match reference", async () => {
    const source = "first target then target"
    const matches = findDocumentText(parseDocument(source), "target")
    expect(matches).toHaveLength(2)
    const setup = await render(source, { query: "target", active: { unit: matches[1]!.unit, start: matches[1]!.start } })
    const targets = spansOf(setup).filter((span) => span.text === "target")
    expect(targets.map((span) => span.bg.toInts())).toEqual([match, active])
  })

  test("keeps heading uppercase presentation after semantic matching", async () => {
    const setup = await render("# Target", { query: "Target" }, {
      config: { headings: { levels: { "1": { uppercase: true } } } },
    })
    const spans = spansOf(setup)
    const target = spans.find((span) => span.text === "TARGET")
    expect(target?.bg.toInts()).toEqual(match)
    expect(spans.find((span) => span.text.includes("#"))?.bg.toInts()).toEqual(base)
  })

  test("maps find highlights through multi-character uppercase expansions", async () => {
    const setup = await render("# straße", { query: "ß" }, {
      width: 40,
      config: { headings: { levels: { "1": { uppercase: true } } } },
    })
    expect(setup.captureCharFrame()).toContain("# STRASSE")
    const spans = spansOf(setup)
    expect(spans.find((span) => span.text === "SS")?.bg.toInts()).toEqual(match)
    expect(spans.find((span) => span.text.includes("STRA"))?.bg.toInts()).toEqual(base)
  })

  test("highlights table cells and keeps the header style and borders", async () => {
    const source = "| Target | Value |\n| --- | --- |\n| target | [target](https://example.com) |"
    const setup = await render(source, { query: "target" })
    const spans = spansOf(setup)
    const matches = spans.filter((span) => span.text.toLowerCase() === "target")
    expect(matches).toHaveLength(3)
    expect(matches.every((span) => span.bg.toInts().join(",") === match.join(","))).toBe(true)
    const header = matches.find((span) => (span.attributes & TextAttributes.BOLD) !== 0)
    expect(header?.fg.toInts()).toEqual(theme.markdown.heading.toInts())
    for (const span of spans.filter((entry) => /[|─]/.test(entry.text))) {
      expect(span.bg.toInts()).not.toEqual(match)
    }
    const findTable = (node: Renderable): MarkdownTableRenderable | undefined => node instanceof MarkdownTableRenderable
      ? node : node.getChildren().map(findTable).find(Boolean)
    const table = findTable(setup.renderer.root)
    const tableChunks = table!.tableData.flat(2) as TextChunk[]
    const linkChunk = tableChunks.find((chunk) => chunk.text === "target" && chunk.link?.url)
    expect(linkChunk?.link?.url).toBe("https://example.com")
    expect(linkChunk?.bg?.toInts()).toEqual(match)
  })

  test("highlights fenced code after asynchronous syntax highlighting", async () => {
    const source = "```ts\nconst target = 1\n```"
    const setup = await render(source, { query: "target" }, { wait: true })
    const spans = spansOf(setup)
    const target = spans.find((span) => span.text.trim() === "target")
    expect(target?.bg.toInts()).toEqual(match)
    expect(target?.fg.toInts()).toEqual(theme.syntax.variable.toInts())
    expect(spans.find((span) => span.text.includes("const"))?.fg.toInts()).toEqual(theme.syntax.keyword.toInts())
  })

  test("adds code highlights after asynchronous highlighting already finished", async () => {
    let setFind!: (value: { query: string } | undefined) => void
    const setup = await testRender(() => {
      const [find, updateFind] = createSignal<{ query: string } | undefined>(undefined)
      setFind = updateFind
      return <MarkdownRenderer content={() => "```ts\nconst target = 1\n```"} renderer={useRenderer()}
        theme={theme} discoverConfig={false} find={() => find()} />
    }, { width: 60, height: 12 })
    await setup.renderOnce()
    await new Promise((resolve) => setTimeout(resolve, 350))
    await setup.renderOnce()
    expect(spansOf(setup).some((span) => span.bg.toInts().join(",") === match.join(","))).toBe(false)

    setFind({ query: "target" })
    await setup.renderOnce()
    await new Promise((resolve) => setTimeout(resolve, 350))
    await setup.renderOnce()
    const target = spansOf(setup).find((span) => span.text.trim() === "target")
    expect(target?.bg.toInts()).toEqual(match)
    expect(target?.fg.toInts()).toEqual(theme.syntax.variable.toInts())
  })

  test("only attaches find chunk handlers to code blocks with matches", async () => {
    const source = "```ts\nconst target = 1\n```\n\n```ts\nconst other = 2\n```\n\n```\nplain value\n```"
    const plain = await render(source, undefined, { width: 60, height: 24, wait: true })
    const plainBlocks = codeBlocksOf(plain.renderer.root)
    expect(plainBlocks).toHaveLength(3)
    expect(plainBlocks.every((block) => block.onChunks === undefined)).toBe(true)
    expect(plainBlocks[2]?.filetype).toBeFalsy()

    const highlighted = await render(source, { query: "target" }, { width: 60, height: 24, wait: true })
    const blocks = codeBlocksOf(highlighted.renderer.root)
    expect(blocks).toHaveLength(3)
    expect(blocks[0]?.onChunks).toBeDefined()
    expect(blocks[1]?.onChunks).toBeUndefined()
    expect(blocks[2]?.onChunks).toBeUndefined()
    expect(blocks[2]?.filetype).toBeFalsy()
  })

  test("highlights plain fenced code without a language", async () => {
    const setup = await render("```\nplain target\n```", { query: "target" }, { wait: true })
    const target = spansOf(setup).find((span) => span.text.trim() === "target")
    expect(target?.bg.toInts()).toEqual(match)
  })

  test("does not highlight Markdown markers", async () => {
    const source = "# target\n\n- [x] target\n\n| A |\n| --- |\n| target |"
    const setup = await render(source, { query: "target" })
    const spans = spansOf(setup)
    expect(spans.filter((span) => span.text === "target").every((span) => span.bg.toInts().join(",") === match.join(","))).toBe(true)
    for (const span of spans.filter((entry) => /[#\-\]\[|]/.test(entry.text) && !entry.text.includes("target"))) {
      expect(span.bg.toInts()).not.toEqual(match)
    }

    const markerSetup = await render(source, { query: "# " })
    expect(spansOf(markerSetup).some((span) => span.bg.toInts().join(",") === match.join(","))).toBe(false)
  })

  test("preserves layout and highlights wrapped or soft-broken text", async () => {
    const source = "alpha beta target gamma delta epsilon\n\nsoft\nbreak\n\n```ts\nconst targetValue = 1\n```"
    const plain = await render(source, undefined, { width: 22, height: 24, wait: true })
    const highlighted = await render(source, { query: "target" }, { width: 22, height: 24, wait: true })
    expect(highlighted.captureCharFrame()).toBe(plain.captureCharFrame())
    const targets = spansOf(highlighted).filter((span) => span.text.includes("target"))
    expect(targets.some((span) => span.bg.toInts().join(",") === match.join(","))).toBe(true)

    const broken = await render("alpha\nbeta", { query: "alpha beta" })
    const brokenSpans = spansOf(broken)
    expect(brokenSpans.some((span) => span.text.includes("alpha") && span.bg.toInts().join(",") === match.join(","))).toBe(true)
    expect(brokenSpans.some((span) => span.text.includes("beta") && span.bg.toInts().join(",") === match.join(","))).toBe(true)
  })

  test("updates reactively when query and active match change", async () => {
    let setQuery!: (value: string) => void
    let setActive!: (value: { unit: number; start: number } | undefined) => void
    const source = "alpha beta"
    const matches = findDocumentText(parseDocument(source), "beta")
    const setup = await testRender(() => {
      const [query, updateQuery] = createSignal("alpha")
      const [activeMatch, updateActive] = createSignal<{ unit: number; start: number } | undefined>(undefined)
      setQuery = updateQuery
      setActive = updateActive
      return <MarkdownRenderer content={() => source} renderer={useRenderer()} theme={theme}
        discoverConfig={false} find={() => ({ query: query(), active: activeMatch() })} />
    }, { width: 40, height: 8 })
    await setup.renderOnce()
    const initial = spansOf(setup)
    expect(initial.find((span) => span.text.includes("alpha"))?.bg.toInts()).toEqual(match)
    expect(initial.find((span) => span.text.includes("beta"))?.bg.toInts()).toEqual(base)

    setQuery("beta")
    setActive({ unit: matches[0]!.unit, start: matches[0]!.start })
    await setup.renderOnce()
    const updated = spansOf(setup)
    expect(updated.find((span) => span.text.includes("alpha"))?.bg.toInts()).toEqual(base)
    expect(updated.find((span) => span.text.includes("beta"))?.bg.toInts()).toEqual(active)
  })

  test("updates highlights during streaming content changes", async () => {
    let setContent!: (value: string) => void
    const setup = await testRender(() => {
      const [content, updateContent] = createSignal("First target\n\nSecond")
      setContent = updateContent
      return <MarkdownRenderer content={() => content()} renderer={useRenderer()} theme={theme}
        discoverConfig={false} find={() => ({ query: "target" })} />
    }, { width: 40, height: 10 })
    await setup.renderOnce()
    expect(spansOf(setup).find((span) => span.text === "target")?.bg.toInts()).toEqual(match)

    setContent("First\n\nSecond target")
    await setup.renderOnce()
    const spans = spansOf(setup)
    expect(spans.find((span) => span.text === "target")?.bg.toInts()).toEqual(match)
    expect(spans.some((span) => span.text.includes("First target"))).toBe(false)
  })

  test("keeps the unit surface around matched chunks", async () => {
    const source = "before target after"
    const surface = parseColor("#314159")
    function Document() {
      return <MarkdownRenderer content={() => source} renderer={useRenderer()} theme={theme} discoverConfig={false}
        unitSurface={() => "#314159"} find={{ query: "target" }} />
    }
    const setup = await testRender(() => <Document />, { width: 40, height: 8 })
    await setup.renderOnce()
    const spans = spansOf(setup)
    expect(spans.find((span) => span.text.includes("before"))?.bg.toInts()).toEqual(surface.toInts())
    expect(spans.find((span) => span.text === "target")?.bg.toInts()).toEqual(match)
    expect(spans.find((span) => span.text.includes("after"))?.bg.toInts()).toEqual(surface.toInts())
  })

  test("derives fallback find colours for a hand-built theme without Theme.find", async () => {
    const { find: _omitted, ...handBuilt } = defaultTheme("dark")
    const expected = deriveFindTheme(handBuilt)
    const setup = await render("target", { query: "target" }, { theme: handBuilt })
    expect(spansOf(setup).find((span) => span.text === "target")?.bg.toInts()).toEqual(expected.match.toInts())
  })
})
