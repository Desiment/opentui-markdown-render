import { TextAttributes, type RGBA, type TextChunk } from "@opentui/core"
import type { HeadingLevel, Theme } from "../theme/types"
import type { HeadingStyles } from "../headings"
import { headingAttributes, headingColor } from "../headings"
import { resolveFindTheme } from "../theme/colors"
import type { Inline } from "../core/document"
import { normalizeFindText, type FindFlowRange } from "../core/find"

export type StyledAtom =
  | { type: "text"; text: string; fg: RGBA; attributes: number; href?: string; marks?: readonly FindFlowRange[]; searchable?: boolean }
  | { type: "math"; content: string; raw: string; open: string; close: string }
  | { type: "break"; hard: true }

export type InlineStyleContext = {
  theme: Theme
  headings: HeadingStyles
  heading?: { level: HeadingLevel }
  quote?: boolean
  link?: { href: string; title?: string | null }
  attributes?: number
  hyperlinks?: boolean
  find?: readonly FindFlowRange[]
}

export type MarkedTextSegment = {
  readonly text: string
  readonly mark: "match" | "active" | null
}

export function splitTextByMarks(text: string, marks: readonly FindFlowRange[] | undefined): MarkedTextSegment[] {
  if (!text) return []
  if (!marks?.length) return [{ text, mark: null }]
  const clipped = marks
    .map((mark) => ({
      start: Math.max(0, Math.min(text.length, mark.start)),
      end: Math.max(0, Math.min(text.length, mark.end)),
      active: mark.active,
    }))
    .filter((mark) => mark.end > mark.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)
  if (!clipped.length) return [{ text, mark: null }]
  const segments: MarkedTextSegment[] = []
  let cursor = 0
  for (const mark of clipped) {
    if (mark.end <= cursor) continue
    const start = Math.max(mark.start, cursor)
    if (start > cursor) segments.push({ text: text.slice(cursor, start), mark: null })
    segments.push({ text: text.slice(start, mark.end), mark: mark.active ? "active" : "match" })
    cursor = mark.end
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor), mark: null })
  return segments
}

function uppercaseWithMarks(text: string, marks: readonly FindFlowRange[] | undefined): { text: string; marks: FindFlowRange[] | undefined } {
  if (!marks?.length) return { text: text.toUpperCase(), marks: undefined }
  let output = ""
  const next: FindFlowRange[] = []
  for (const segment of splitTextByMarks(text, marks)) {
    const start = output.length
    output += segment.text.toUpperCase()
    if (segment.mark && output.length > start) {
      next.push({ start, end: output.length, active: segment.mark === "active" })
    }
  }
  return { text: output, marks: next.length ? next : undefined }
}

function rawOffsetForNormalized(raw: string, offset: number): number {
  let normalized = 0
  let index = 0
  while (index < raw.length && normalized < offset) {
    if (raw[index] === "\r" && raw[index + 1] === "\n") {
      index += 2
      normalized++
    } else if (raw[index] === "\n") {
      index++
      normalized++
    } else {
      index++
      normalized++
    }
  }
  return index
}

export function flattenInline(inlines: readonly Inline[], ctx: InlineStyleContext): StyledAtom[] {
  const out: StyledAtom[] = []
  const baseAttr = (ctx.attributes ?? 0) |
    (ctx.heading ? headingAttributes(ctx.headings[ctx.heading.level]) : 0) |
    (ctx.quote ? TextAttributes.ITALIC : 0)
  const quote = !!ctx.quote
  const linkCtx = ctx.link
  const findRanges = ctx.find
  const trackingFind = findRanges !== undefined
  let searchOffset = 0

  function emitText(
    text: string,
    fg: RGBA,
    attributes: number,
    href?: string,
    searchable = true,
    uppercase = false,
  ) {
    let marks: FindFlowRange[] | undefined
    if (trackingFind && searchable) {
      const normalizedLength = normalizeFindText(text).length
      const start = searchOffset
      const end = start + normalizedLength
      if (findRanges!.length) {
        const nextMarks: FindFlowRange[] = []
        for (const range of findRanges!) {
          if (range.end <= start || range.start >= end) continue
          const localStart = Math.max(range.start, start) - start
          const localEnd = Math.min(range.end, end) - start
          const markStart = rawOffsetForNormalized(text, localStart)
          const markEnd = rawOffsetForNormalized(text, localEnd)
          if (markEnd > markStart) nextMarks.push({ start: markStart, end: markEnd, active: range.active })
        }
        if (nextMarks.length) marks = nextMarks
      }
      searchOffset = end
    }
    let atomText = text
    if (uppercase) {
      const transformed = uppercaseWithMarks(text, marks)
      atomText = transformed.text
      marks = transformed.marks
    }
    const atom: Extract<StyledAtom, { type: "text" }> = { type: "text", text: atomText, fg, attributes, href }
    if (!searchable) atom.searchable = false
    if (marks?.length) atom.marks = marks
    out.push(atom)
  }

  function walk(
    list: readonly Inline[],
    attr: number,
    link: { href: string; title?: string | null } | undefined,
    uppercase = false,
  ) {
    for (const node of list) {
      if (node.type === "text") {
        let fg = ctx.theme.markdown.text
        if (quote && !link && !ctx.heading) fg = ctx.theme.markdown.blockQuote
        if (ctx.heading) fg = headingColor(ctx.theme, ctx.heading.level)
        if (link) fg = ctx.theme.markdown.linkText
        else if (attr & TextAttributes.BOLD && !ctx.heading) fg = ctx.theme.markdown.strong
        else if (attr & TextAttributes.ITALIC && !ctx.heading && !quote) fg = ctx.theme.markdown.emphasis
        if (node.text) emitText(node.text, fg, baseAttr | attr | (link ? TextAttributes.UNDERLINE : 0), link?.href, true, uppercase)
        continue
      }
      if (node.type === "code") {
        // code has priority styling
        const fg = ctx.theme.markdown.code
        emitText(node.text, fg, TextAttributes.NONE, link?.href)
        continue
      }
      if (node.type === "math") {
        out.push({ type: "math", content: node.content, raw: node.raw, open: node.open, close: node.close })
        if (trackingFind) searchOffset += node.content.length
        continue
      }
      if (node.type === "break") {
        out.push({ type: "break", hard: true })
        if (trackingFind) searchOffset += 1
        continue
      }
      if (node.type === "strong") {
        walk(node.children, attr | TextAttributes.BOLD, link)
        continue
      }
      if (node.type === "em") {
        walk(node.children, attr | TextAttributes.ITALIC, link)
        continue
      }
      if (node.type === "del") {
        walk(node.children, attr | TextAttributes.STRIKETHROUGH, link)
        continue
      }
      if (node.type === "link") {
        const l = { href: node.href, title: node.title }
        walk(node.children, attr, l)
        const label = node.children.map((child) => child.type === "text" || child.type === "code" ? child.text : "").join("")
        if (ctx.hyperlinks === false && label !== node.href) {
          emitText(` (${node.href})`, ctx.theme.markdown.link, baseAttr, node.href, false)
        }
        continue
      }
      if (node.type === "inline-image") {
        const l = link
        // render alt as text with link style
        if (node.alt) emitText(node.alt, ctx.theme.markdown.linkText, baseAttr | attr, l?.href || node.href)
        else emitText(node.href || "image", ctx.theme.markdown.linkText, baseAttr | attr, l?.href || node.href, false)
        continue
      }
    }
  }

  const headingUppercase = ctx.heading ? ctx.headings[ctx.heading.level]?.uppercase === true : false
  walk(inlines, baseAttr, linkCtx, headingUppercase)
  return out
}

export function toTableChunks(inlines: readonly Inline[], theme: Theme, headings: HeadingStyles, hyperlinks = true, find?: readonly FindFlowRange[]): TextChunk[] {
  const chunks: TextChunk[] = []
  const colors = find?.length ? resolveFindTheme(theme) : undefined
  for (const atom of flattenInline(inlines, { theme, headings, hyperlinks, find })) {
    if (atom.type === "text") {
      const base = { __isChunk: true as const, fg: atom.fg, attributes: atom.attributes,
        ...(atom.href ? { link: { url: atom.href } } : {}) }
      if (atom.marks?.length && colors) {
        for (const segment of splitTextByMarks(atom.text, atom.marks)) {
          chunks.push({ ...base, text: segment.text,
            ...(segment.mark ? { bg: segment.mark === "active" ? colors.active : colors.match } : {}) })
        }
      } else {
        chunks.push({ ...base, text: atom.text })
      }
    } else if (atom.type === "math") {
      chunks.push({ __isChunk: true, text: atom.raw, fg: theme.markdown.text })
    } else {
      chunks.push({ __isChunk: true, text: "\n", fg: theme.markdown.text })
    }
  }
  return chunks.length ? chunks : [{ __isChunk: true, text: " ", fg: theme.markdown.text }]
}
