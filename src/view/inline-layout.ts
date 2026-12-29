import stringWidth from "string-width"
import type { FindFlowRange } from "../core/find"
import type { StyledAtom } from "./inline-style"

export type MathMeasure = { columns: number; rows: number; baseline: number }
export type MathVariant = "normal" | "compact" | "standard"
export type LayoutRun = { atom: Extract<StyledAtom, { type: "text" | "math" }>; columns: number; rows: number; variant?: MathVariant }
export type LayoutLine = { runs: LayoutRun[]; columns: number; height: number; textRow: number }
type TextAtom = Extract<StyledAtom, { type: "text" }>

export function sliceStyledAtom(atom: TextAtom, start: number, end: number): TextAtom {
  const text = atom.text.slice(start, end)
  const next: TextAtom = { ...atom, text }
  if (atom.marks?.length) {
    const marks: FindFlowRange[] = []
    for (const mark of atom.marks) {
      const markStart = Math.max(mark.start, start)
      const markEnd = Math.min(mark.end, end)
      if (markEnd <= markStart) continue
      marks.push({ start: markStart - start, end: markEnd - start, active: mark.active })
    }
    if (marks.length) next.marks = marks
    else delete next.marks
  }
  return next
}

export function trimStartStyledAtom(atom: TextAtom): TextAtom {
  const trimmed = atom.text.trimStart()
  if (trimmed.length === atom.text.length) return atom
  return sliceStyledAtom(atom, atom.text.length - trimmed.length, atom.text.length)
}

export function trimEndStyledAtom(atom: TextAtom): TextAtom {
  const end = atom.text.trimEnd().length
  if (end === atom.text.length) return atom
  return sliceStyledAtom(atom, 0, end)
}

// Soft newlines in Markdown prose become spaces before layout. Rebasing the
// mark ranges here keeps find highlights attached to the same characters while
// leaving all width measurements independent of marks.
export function normalizeStyledAtom(atom: TextAtom): TextAtom {
  if (!/\r?\n/.test(atom.text)) return atom
  let text = ""
  const map = new Array<number>(atom.text.length + 1)
  map[0] = 0
  let index = 0
  while (index < atom.text.length) {
    if (atom.text[index] === "\r" && atom.text[index + 1] === "\n") {
      text += " "
      map[index + 1] = text.length
      map[index + 2] = text.length
      index += 2
    } else if (atom.text[index] === "\n") {
      text += " "
      map[index + 1] = text.length
      index += 1
    } else {
      text += atom.text[index]
      map[index + 1] = text.length
      index += 1
    }
  }
  const next: TextAtom = { ...atom, text }
  if (atom.marks?.length) {
    const marks: FindFlowRange[] = []
    for (const mark of atom.marks) {
      const start = map[Math.max(0, Math.min(atom.text.length, mark.start))]!
      const end = map[Math.max(0, Math.min(atom.text.length, mark.end))]!
      if (end > start) marks.push({ start, end, active: mark.active })
    }
    if (marks.length) next.marks = marks
    else delete next.marks
  }
  return next
}

function hardChunkRanges(content: string, columns: number): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = []
  let current = ""
  let chunkStart = 0
  let offset = 0
  for (const character of content) {
    const nextOffset = offset + character.length
    if (current && stringWidth(current + character) > columns) {
      ranges.push({ start: chunkStart, end: offset })
      chunkStart = offset
      current = character
    } else {
      current += character
    }
    offset = nextOffset
  }
  if (current) ranges.push({ start: chunkStart, end: offset })
  return ranges
}

// Measurements, compact collision checks, and standard-size choices use the
// shared styled AST.
export function layoutAtoms(
  atoms: readonly StyledAtom[],
  columns: number,
  measureOf: (content: string) => { normal: MathMeasure; compact: MathMeasure; standard: MathMeasure } | undefined,
  compactOverflow: boolean,
): LayoutLine[] {
  columns = Math.max(1, columns)
  const lines: LayoutLine[] = []
  let current: LayoutLine = { runs: [], columns: 0, height: 1, textRow: 0 }
  const flush = (force = false) => {
    if (!current.runs.length && !force) return
    lines.push(current)
    current = { runs: [], columns: 0, height: 1, textRow: 0 }
  }
  const place = (run: LayoutRun, textRow = 0) => {
    const add = (entry: LayoutRun) => {
      current.runs.push(entry)
      current.columns += entry.columns
      current.height = Math.max(current.height, entry.rows, textRow + 1)
      current.textRow = Math.max(current.textRow, textRow)
    }
    if (current.columns + run.columns <= columns || !current.runs.length) {
      add(run)
      return
    }
    if (run.atom.type === "text") {
      const atom = trimStartStyledAtom(run.atom)
      const trimmed = { ...run, atom, columns: stringWidth(atom.text) }
      if (current.columns + trimmed.columns <= columns) {
        add(trimmed)
        return
      }
      flush()
      add(trimmed)
      return
    }
    flush()
    add(run)
  }

  for (const atom of atoms) {
    if (atom.type === "break") {
      flush(true)
      continue
    }
    if (atom.type === "math") {
      const natural = measureOf(atom.content)?.normal
      const squeezed = natural ? natural.columns > columns : false
      const entry: LayoutRun = natural
        ? { atom, columns: squeezed ? columns : natural.columns, rows: Math.max(1, Math.round(squeezed ? natural.rows * columns / natural.columns : natural.rows)) }
        : { atom, columns: Math.min(columns, Math.max(3, atom.raw.length)), rows: 1 }
      place(entry, natural ? Math.max(0, Math.ceil(natural.baseline) - 1) : 0)
      continue
    }
    // Soft newlines in Markdown prose are spaces. A hard break is its own atom.
    const normalizedAtom = normalizeStyledAtom(atom)
    const normalized = normalizedAtom.text
    const words = normalized.match(/\s*\S+\s*/g) ?? (normalized ? [normalized] : [])
    let cursor = 0
    for (const word of words) {
      const wordStart = cursor
      const wordEnd = cursor + word.length
      cursor = wordEnd
      if (stringWidth(word) > columns) {
        const trimmedEnd = wordStart + word.trimEnd().length
        const trimmed = sliceStyledAtom(normalizedAtom, wordStart, trimmedEnd)
        for (const range of hardChunkRanges(trimmed.text, columns)) {
          const chunk = sliceStyledAtom(trimmed, range.start, range.end)
          place({ atom: chunk, columns: stringWidth(chunk.text), rows: 1 })
        }
      } else {
        const sliced = sliceStyledAtom(normalizedAtom, wordStart, wordEnd)
        place({ atom: sliced, columns: stringWidth(word), rows: 1 })
      }
    }
  }
  flush()

  if (compactOverflow) {
    let changed = true
    while (changed) {
      changed = false
      const occupied = lines.flatMap((line, row) => {
        let column = 0
        return line.runs.map((entry) => {
          const area = {
            entry, column,
            row: row + (entry.atom.type === "text" ? line.textRow : 0),
            rows: entry.atom.type === "math" ? entry.rows : 1,
          }
          column += entry.columns
          return area
        })
      })
      for (const area of occupied) {
        if (area.entry.atom.type !== "math" || area.entry.variant === "compact" || area.rows <= 1) continue
        const collision = occupied.some((other) =>
          other.entry !== area.entry &&
          other.column < area.column + area.entry.columns &&
          area.column < other.column + other.entry.columns &&
          other.row < area.row + area.rows &&
          area.row + 1 < other.row + other.rows,
        )
        if (!collision) continue
        const compact = measureOf(area.entry.atom.content)?.compact
        if (!compact) continue
        area.entry.variant = "compact"
        area.entry.columns = compact.columns
        area.entry.rows = compact.rows
        changed = true
      }
    }
  }
  for (const line of lines) {
    const entry = line.runs.at(-1)
    if (!entry || entry.atom.type !== "math" || entry.variant === "compact") continue
    const standard = measureOf(entry.atom.content)?.standard
    if (!standard || line.columns - entry.columns + standard.columns > columns) continue
    entry.variant = "standard"
    entry.columns = standard.columns
    entry.rows = standard.rows
  }
  for (const line of lines) {
    line.columns = line.runs.reduce((total, entry) => total + entry.columns, 0)
    line.textRow = Math.max(0, ...line.runs.flatMap((entry) => {
      if (entry.atom.type !== "math") return []
      const measured = measureOf(entry.atom.content)
      return measured ? [Math.max(0, Math.ceil(measured[entry.variant ?? "normal"].baseline) - 1)] : []
    }))
    line.height = Math.max(1, line.textRow + 1, ...line.runs.map((entry) => entry.rows))
  }
  return lines
}
