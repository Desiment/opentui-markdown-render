import { createEffect, createMemo, For, Show } from "solid-js"
import { StyledText, type RGBA, type TextChunk, type TextRenderable } from "@opentui/core"
import { mosaicScale, type CanvasGraphics } from "../graphics"
import { mathImageID, rgbaToHex } from "../math"
import { layoutAtoms, trimEndStyledAtom, type LayoutRun, type MathVariant } from "./inline-layout"
import { flattenInline, splitTextByMarks, type InlineStyleContext } from "./inline-style"
import { useInlineMathImages } from "./inline-math"
import type { Inline } from "../core/document"
import type { FindFlowRange } from "../core/find"
import type { Theme, HeadingLevel } from "../theme/types"
import { resolveFindTheme } from "../theme/colors"
import { headingColor, type HeadingStyles } from "../headings"

export type InlineFlowProps = {
  inlines: readonly Inline[]
  columns: number
  theme: Theme
  headings: HeadingStyles
  graphics: CanvasGraphics
  surface: () => string
  quote?: boolean
  heading?: { level: HeadingLevel }
  prefix?: (index: number) => string
  prefixColor?: () => RGBA
  prefixChunks?: (index: number) => TextChunk[]
  find?: () => readonly FindFlowRange[] | undefined
}

function PrefixSegment(props: { chunks: () => TextChunk[]; width: number }) {
  let ref: TextRenderable | undefined
  const update = () => {
    const content = new StyledText(props.chunks())
    if (ref) ref.content = content
    return content
  }
  createEffect(update)
  return <text ref={(renderable) => {
    ref = renderable
    renderable.content = update()
  }} wrapMode="none" width={props.width} flexShrink={0} />
}

function StyledSegment(props: { entry: LayoutRun; textRow: number; uppercase: boolean; theme: Theme }) {
  let ref: TextRenderable | undefined
  const update = () => {
    const atom = props.entry.atom
    let content = new StyledText([])
    if (atom.type === "text") {
      const chunks: TextChunk[] = []
      const colors = atom.marks?.length ? resolveFindTheme(props.theme) : undefined
      for (const segment of splitTextByMarks(atom.text, atom.marks)) {
        const text = props.uppercase ? segment.text.toUpperCase() : segment.text
        if (!text) continue
        chunks.push({
          __isChunk: true, text, fg: atom.fg, attributes: atom.attributes,
          ...(atom.href ? { link: { url: atom.href } } : {}),
          ...(segment.mark && colors ? { bg: segment.mark === "active" ? colors.active : colors.match } : {}),
        })
      }
      content = new StyledText(chunks)
    }
    if (ref) ref.content = content
    return content
  }
  createEffect(update)
  return <text ref={(renderable) => {
    ref = renderable
    renderable.content = update()
  }} width={props.entry.columns} flexShrink={0} wrapMode="none" marginTop={props.textRow} />
}

export function InlineFlow(props: InlineFlowProps) {
  const atoms = createMemo(() => {
    const ctx: InlineStyleContext = { theme: props.theme, headings: props.headings, quote: props.quote, heading: props.heading,
      hyperlinks: props.graphics.hyperlinks?.() ?? true, find: props.find?.() }
    return flattenInline(props.inlines, ctx)
  })
  const contents = createMemo(() => [...new Set(atoms().flatMap((atom) => atom.type === "math" ? [atom.content] : []))])
  const foreground = () => rgbaToHex(props.heading ? headingColor(props.theme, props.heading.level) : props.theme.text.base)
  const images = useInlineMathImages(contents, foreground, props.surface, props.graphics.cell)
  const scale = createMemo(() => mosaicScale(props.graphics.protocol()))
  const prefixWidth = () => props.prefix?.(0).length ?? 0
  const columns = () => Math.max(1, props.columns - prefixWidth())
  const uppercase = () => props.heading ? props.headings[props.heading.level]?.uppercase === true : false
  const lines = createMemo(() => layoutAtoms(atoms(), columns(), (content) => {
    const image = images().get(content)
    if (!image) return undefined
    return {
      normal: { columns: Math.max(1, Math.round(image.normal.columns * scale())), rows: Math.max(1, Math.round(image.normal.rows * scale())), baseline: image.normal.baseline * scale() },
      compact: { columns: Math.max(1, Math.round(image.compact.columns * scale())), rows: image.compact.rows === 1 ? 1 : Math.max(1, Math.round(image.compact.rows * scale())), baseline: image.compact.baseline * scale() },
      standard: { columns: Math.max(1, Math.round(image.standard.columns * scale())), rows: Math.max(1, Math.round(image.standard.rows * scale())), baseline: image.standard.baseline * scale() },
    }
  }, props.graphics.protocol() !== "blocks"))

  return (
    <box width="100%" flexDirection="column" flexShrink={0}>
      <For each={lines()}>
        {(line, index) => (
          <box flexDirection="row" alignItems="flex-start" width="100%" height={line.height} flexShrink={0} backgroundColor={props.surface()}>
            <Show when={props.prefix}>
              <Show when={props.prefixChunks} fallback={<text fg={props.prefixColor?.() ?? props.theme.markdown.text}
                wrapMode="none" width={prefixWidth()} flexShrink={0}>{props.prefix?.(index()) ?? ""}</text>}>
                {(chunks) => <PrefixSegment chunks={() => chunks()(index())} width={prefixWidth()} />}
              </Show>
            </Show>
            <For each={line.runs}>
              {(entry, position) => {
                const atom = entry.atom
                if (atom.type === "text") {
                  const visible = position() === line.runs.length - 1 ? trimEndStyledAtom(atom) : atom
                  return <StyledSegment entry={{ ...entry, atom: visible }} textRow={line.textRow}
                    uppercase={uppercase()} theme={props.theme} />
                }
                const variant: MathVariant = entry.variant ?? "normal"
                return (
                  <Show when={images().get(atom.content)?.[variant]} fallback={
                    <text fg={props.theme.text.muted} wrapMode="none" width={entry.columns} flexShrink={0}>{atom.raw}</text>
                  }>
                    {(image) => (
                      <image
                        id={`opentui-markdown-math-${mathImageID(atom.content, false, foreground(), props.graphics.cell(), 1, variant === "compact", variant === "standard")}-${props.surface()}`}
                        source={image().png}
                        fit="fit"
                        protocol="auto"
                        width={entry.columns}
                        height={entry.rows}
                        flexShrink={0}
                      />
                    )}
                  </Show>
                )
              }}
            </For>
          </box>
        )}
      </For>
    </box>
  )
}
