import { describe, expect, test } from "bun:test"
import { findDocumentText as findFromCore, parseDocument, type Document } from "../src/core"
import { buildFindPlan } from "../src/core/find"

function matches(source: string, query: string) {
  return findFromCore(parseDocument(source), query).map(({ unit, start, end }) => ({ unit, start, end }))
}

describe("findDocumentText", () => {
  test("matches literal substrings without regular-expression syntax", () => {
    const document = parseDocument("a.b axb")
    expect(findFromCore(document, "a.").map(({ start, end }) => ({ start, end }))).toEqual([{ start: 0, end: 2 }])
    expect(findFromCore(document, ".").map(({ start, end }) => ({ start, end }))).toEqual([{ start: 1, end: 2 }])
    expect(findFromCore(document, "a.*")).toEqual([])
    expect(findFromCore(document, "[")).toEqual([])
  })

  test("uses smart case and leftmost non-overlapping matches", () => {
    expect(matches("Alpha alpha ALPHA", "alpha").map(({ start, end }) => ({ start, end }))).toEqual([
      { start: 0, end: 5 },
      { start: 6, end: 11 },
      { start: 12, end: 17 },
    ])
    expect(matches("Alpha alpha ALPHA", "Alpha").map(({ start, end }) => ({ start, end }))).toEqual([
      { start: 0, end: 5 },
    ])
    expect(matches("Alpha alpha ALPHA", "ALPHA").map(({ start, end }) => ({ start, end }))).toEqual([
      { start: 12, end: 17 },
    ])
    expect(matches("aaaa", "aa").map(({ start, end }) => ({ start, end }))).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ])
    expect(matches("aaa", "aa").map(({ start, end }) => ({ start, end }))).toEqual([{ start: 0, end: 2 }])
  })

  test("returns no matches for an empty query", () => {
    expect(findFromCore(parseDocument("anything"), "")).toEqual([])
  })

  test("uses render-unit ordinals and source ranges", () => {
    const source = "Intro\n\n- one\n  - nested\n- two\n\nTail"
    const document = parseDocument(source)
    const nested = findFromCore(document, "nested")
    expect(nested).toHaveLength(1)
    expect(nested[0]).toMatchObject({ unit: 1, start: 4, end: 10 })
    expect(nested[0]?.unitSource).toEqual(document.blocks[1]?.type === "list" ? document.blocks[1].items[0]?.source : null)
    expect(source.slice(nested[0]!.unitSource!.start, nested[0]!.unitSource!.end)).toBe("- one\n  - nested\n")

    const tail = findFromCore(document, "Tail")
    expect(tail).toHaveLength(1)
    expect(tail[0]).toMatchObject({ unit: 3, start: 0, end: 4 })
    expect(tail[0]?.unitSource).toEqual(document.blocks[2]?.source)
  })

  test("counts a Mermaid block as a unit but excludes its source from search", () => {
    const source = "```mermaid\nflowchart LR\n A-->B\n```\n\nTail"
    const document = parseDocument(source)
    expect(findFromCore(document, "flowchart")).toEqual([])
    expect(findFromCore(document, "Tail")).toMatchObject([{ unit: 1, start: 0, end: 4 }])
  })

  test("keeps unit source null when a synthetic document has no source ranges", () => {
    const document: Document = {
      source: "",
      blocks: [{
        type: "paragraph", raw: "Synthetic", source: null,
        children: [{ type: "text", text: "Synthetic" }],
      }],
    }
    expect(findFromCore(document, "thet")).toEqual([
      { unit: 0, start: 3, end: 7, unitSource: null },
    ])
  })

  test("separates flows so single-line queries cannot cross them", () => {
    const table = "| foo | bar |\n| --- | --- |\n| baz | qux |"
    expect(matches(table, "foobar")).toEqual([])
    expect(matches(table, "foo bar")).toEqual([])
    expect(matches(table, "foo")).toEqual([{ unit: 0, start: 0, end: 3 }])
    expect(matches(table, "bar")).toEqual([{ unit: 0, start: 4, end: 7 }])
    expect(matches(table, "baz")).toEqual([{ unit: 0, start: 8, end: 11 }])
    expect(matches(table, "qux")).toEqual([{ unit: 0, start: 12, end: 15 }])

    const paragraph = "foo\nbar"
    expect(matches(paragraph, "foo bar")).toEqual([{ unit: 0, start: 0, end: 7 }])
    expect(matches(paragraph, "o b")).toEqual([{ unit: 0, start: 2, end: 5 }])

    const hardBreak = "one  \ntwo"
    expect(matches(hardBreak, "one two")).toEqual([])
    expect(matches(hardBreak, "one\ntwo")).toEqual([{ unit: 0, start: 0, end: 7 }])
  })

  test("includes semantic text and excludes Markdown syntax and destinations", () => {
    const source = [
      "# Head",
      "",
      "- [x] task",
      "",
      "Paragraph **bold** *em* ~~del~~ `code` [label](https://dest.example/title \"title\") ![alt](img.png) $x^2$.",
      "",
      "```ts",
      "const answer = 42",
      "```",
      "",
      "| Name | Value |",
      "| --- | --- |",
      "| foo | bar |",
      "",
      "$$",
      "xy",
      "$$",
      "",
      "![Diagram](pic.png)",
      "",
      "<div>raw</div>",
      "",
      "```mermaid",
      "flowchart LR",
      " A-->B",
      "```",
    ].join("\n")
    const document = parseDocument(source)
    const found = (query: string) => findFromCore(document, query).map(({ unit, start, end }) => ({ unit, start, end }))

    expect(found("Head")).toEqual([{ unit: 0, start: 0, end: 4 }])
    expect(found("#")).toEqual([])
    expect(found("task")).toEqual([{ unit: 1, start: 0, end: 4 }])
    expect(found("- ")).toEqual([])
    expect(found("[x]")).toEqual([])
    expect(found("Paragraph")).toEqual([{ unit: 2, start: 0, end: 9 }])
    expect(found("bold")).toHaveLength(1)
    expect(found("em")).toHaveLength(1)
    expect(found("del")).toHaveLength(1)
    expect(found("code")).toEqual([{ unit: 2, start: 22, end: 26 }])
    expect(found("label")).toHaveLength(1)
    expect(found("dest")).toEqual([])
    expect(found("title")).toEqual([])
    expect(found("alt")).toHaveLength(1)
    expect(found("img.png")).toEqual([])
    expect(found("x^2")).toHaveLength(1)
    expect(found("$x^2$")).toEqual([])
    expect(found("const answer = 42")).toEqual([{ unit: 3, start: 0, end: 17 }])
    expect(found("```")).toEqual([])
    expect(found("ts")).toEqual([])
    expect(found("Name")).toEqual([{ unit: 4, start: 0, end: 4 }])
    expect(found("Value")).toEqual([{ unit: 4, start: 5, end: 10 }])
    expect(found("foo")).toEqual([{ unit: 4, start: 11, end: 14 }])
    expect(found("|")).toEqual([])
    expect(found("---")).toEqual([])
    expect(found("xy")).toEqual([{ unit: 5, start: 1, end: 3 }])
    expect(found("$$")).toEqual([])
    expect(found("Diagram")).toEqual([{ unit: 6, start: 0, end: 7 }])
    expect(found("pic.png")).toEqual([])
    expect(found("raw")).toEqual([{ unit: 7, start: 5, end: 8 }])
    expect(found("flowchart")).toEqual([])
  })

  test("uses UTF-16 offsets for non-BMP characters", () => {
    const emoji = findFromCore(parseDocument("A😀B A😀B"), "😀")
    expect(emoji.map(({ start, end }) => ({ start, end }))).toEqual([
      { start: 1, end: 3 },
      { start: 6, end: 8 },
    ])
    const accents = findFromCore(parseDocument("É é"), "é")
    expect(accents.map(({ start, end }) => ({ start, end }))).toEqual([
      { start: 0, end: 1 },
      { start: 2, end: 3 },
    ])
    expect(findFromCore(parseDocument("É é"), "É").map(({ start, end }) => ({ start, end }))).toEqual([
      { start: 0, end: 1 },
    ])
  })

  test("plans ranges by AST flow owner and marks the active match", () => {
    const document = parseDocument("alpha beta alpha")
    const paragraph = document.blocks[0]
    if (paragraph?.type !== "paragraph") throw new Error("expected paragraph")
    const matches = findFromCore(document, "alpha")
    expect(matches).toHaveLength(2)
    const plan = buildFindPlan(document, "alpha", { unit: 0, start: matches[1]!.start })
    expect(plan.get(paragraph.children)).toEqual([
      { start: 0, end: 5, active: false },
      { start: 11, end: 16, active: true },
    ])

    const tableDocument = parseDocument("| one | two |\n| --- | --- |\n| three | four |")
    const table = tableDocument.blocks[0]
    if (table?.type !== "table") throw new Error("expected table")
    expect(buildFindPlan(tableDocument, "two").get(table.header[1]!.children))
      .toEqual([{ start: 0, end: 3, active: false }])
  })
})
