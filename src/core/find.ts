import type { Block, Document, Inline, SourceRange } from "./document"

export type FindMatchRef = {
  readonly unit: number
  readonly start: number
}

export type FindMatch = FindMatchRef & {
  readonly end: number
  readonly unitSource: SourceRange | null
}

export type FindHighlight = {
  readonly query: string
  readonly active?: FindMatchRef
}

// A match range in a single flow's searchable text. The view rebases these
// ranges onto rendered atoms and chunks.
export type FindFlowRange = {
  readonly start: number
  readonly end: number
  readonly active: boolean
}

export type FindPlan = WeakMap<object, readonly FindFlowRange[]>

type Flow = {
  readonly owner: object
  readonly text: string
}

export function normalizeFindText(text: string): string {
  return text.replace(/\r?\n/g, " ")
}

function inlineText(inlines: readonly Inline[]): string {
  let text = ""
  for (const node of inlines) {
    switch (node.type) {
      case "text":
      case "code":
        text += normalizeFindText(node.text)
        break
      case "strong":
      case "em":
      case "del":
      case "link":
        text += inlineText(node.children)
        break
      case "inline-image":
        text += normalizeFindText(node.alt)
        break
      case "break":
        text += "\n"
        break
      case "math":
        text += node.content
        break
    }
  }
  return text
}

function pushInlineFlow(owner: readonly Inline[], flows: Flow[]): void {
  flows.push({ owner, text: inlineText(owner) })
}

function collectBlockFlows(block: Block, flows: Flow[]): void {
  switch (block.type) {
    case "paragraph":
    case "heading":
      pushInlineFlow(block.children, flows)
      break
    case "quote":
      for (const child of block.blocks) collectBlockFlows(child, flows)
      break
    case "list":
      for (const item of block.items) {
        for (const child of item.blocks) collectBlockFlows(child, flows)
      }
      break
    case "table":
      for (const cell of block.header) pushInlineFlow(cell.children, flows)
      for (const row of block.rows) {
        for (const cell of row) pushInlineFlow(cell.children, flows)
      }
      break
    case "code":
      flows.push({ owner: block, text: block.content })
      break
    case "display-math":
      flows.push({ owner: block, text: block.content })
      break
    case "image":
      flows.push({ owner: block, text: block.alt })
      break
    case "literal":
      flows.push({ owner: block, text: block.text })
      break
    case "mermaid":
    case "rule":
      break
  }
}

function findRanges(text: string, query: string): Array<{ start: number; end: number }> {
  if (!query) return []
  const ranges: Array<{ start: number; end: number }> = []
  const caseSensitive = /\p{Lu}/u.test(query)
  if (caseSensitive) {
    let from = 0
    while (from <= text.length - query.length) {
      const index = text.indexOf(query, from)
      if (index === -1) break
      ranges.push({ start: index, end: index + query.length })
      from = index + query.length
    }
    return ranges
  }
  const needle = query.toLowerCase()
  const length = query.length
  for (let index = 0; index + length <= text.length;) {
    if (text.slice(index, index + length).toLowerCase() === needle) {
      ranges.push({ start: index, end: index + length })
      index += length
    } else {
      index++
    }
  }
  return ranges
}

function scanDocument(document: Document, query: string, active?: FindMatchRef): { matches: FindMatch[]; plan: FindPlan } {
  const matches: FindMatch[] = []
  const plan: FindPlan = new WeakMap()
  if (!query) return { matches, plan }

  let unit = 0
  const consumeUnit = (flows: readonly Flow[], unitSource: SourceRange | null) => {
    const currentUnit = unit++
    const spans: Array<{ flow: Flow; start: number }> = []
    let text = ""
    for (const flow of flows) {
      if (spans.length) text += "\n"
      spans.push({ flow, start: text.length })
      text += flow.text
    }
    for (const match of findRanges(text, query)) {
      const activeMatch = active?.unit === currentUnit && active.start === match.start
      matches.push({ unit: currentUnit, start: match.start, end: match.end, unitSource })
      for (const { flow, start } of spans) {
        const flowEnd = start + flow.text.length
        const startOffset = Math.max(match.start, start)
        const endOffset = Math.min(match.end, flowEnd)
        if (startOffset >= endOffset) continue
        const range: FindFlowRange = {
          start: startOffset - start,
          end: endOffset - start,
          active: activeMatch,
        }
        const existing = plan.get(flow.owner)
        if (existing) (existing as FindFlowRange[]).push(range)
        else plan.set(flow.owner, [range])
      }
    }
  }

  for (const block of document.blocks) {
    if (block.type === "list") {
      for (const item of block.items) {
        const flows: Flow[] = []
        for (const child of item.blocks) collectBlockFlows(child, flows)
        consumeUnit(flows, item.source ?? null)
      }
    } else {
      const flows: Flow[] = []
      collectBlockFlows(block, flows)
      consumeUnit(flows, block.source ?? null)
    }
  }
  return { matches, plan }
}

export function findDocumentText(document: Document, query: string): FindMatch[] {
  return scanDocument(document, query).matches
}

export function buildFindPlan(document: Document, query: string, active?: FindMatchRef): FindPlan {
  return scanDocument(document, query, active).plan
}
