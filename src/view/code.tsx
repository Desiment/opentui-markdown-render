import { infoStringToFiletype, type CodeRenderable, type OnChunksCallback, type SyntaxStyle, type TextChunk } from "@opentui/core"
import { useRenderer } from "@opentui/solid"
import { createEffect, onCleanup } from "solid-js"
import { generateSyntax } from "../theme/syntax"
import { resolveFindTheme } from "../theme/colors"
import type { FindFlowRange } from "../core/find"
import type { Theme } from "../theme/types"
import type { HeadingStyles } from "../headings"
import { splitTextByMarks } from "./inline-style"
import { frameBorderColor } from "./frame"

export type CodeBlockProps = {
  content: string
  language: string | null
  theme: Theme
  headings: HeadingStyles
  syntaxStyle?: SyntaxStyle
  find?: () => readonly FindFlowRange[] | undefined
}

function applyFindToCodeChunks(
  chunks: TextChunk[],
  sourceRanges: readonly { readonly start: number; readonly end: number }[] | undefined,
  ranges: readonly FindFlowRange[],
  colors: { readonly match: import("@opentui/core").RGBA; readonly active: import("@opentui/core").RGBA },
): TextChunk[] {
  if (!ranges.length) return chunks
  const result: TextChunk[] = []
  let cursor = 0
  for (let index = 0; index < chunks.length; index++) {
    const chunk = chunks[index]!
    const source = sourceRanges?.[index] ?? { start: cursor, end: cursor + chunk.text.length }
    cursor = source.end
    const overlapping = ranges.filter((range) => range.end > source.start && range.start < source.end)
    if (!overlapping.length) {
      result.push(chunk)
      continue
    }
    const marks: FindFlowRange[] = overlapping.map((range) => ({
      start: Math.max(range.start, source.start) - source.start,
      end: Math.min(range.end, source.end) - source.start,
      active: range.active,
    }))
    for (const segment of splitTextByMarks(chunk.text, marks)) {
      if (!segment.text) continue
      result.push({
        ...chunk,
        text: segment.text,
        ...(segment.mark ? { bg: segment.mark === "active" ? colors.active : colors.match } : {}),
      })
    }
  }
  return result
}

export function resolveCodeFiletype(language: string | null) {
  const token = language?.trim().split(/\s+/, 1)[0]?.toLowerCase() ?? ""
  return token === "jsonc" ? "json" : infoStringToFiletype(language ?? "")
}

export function CodeBlock(props: CodeBlockProps) {
  const renderer = useRenderer()
  const nativeScene = (renderer as typeof renderer & { readonly nativeScene?: object }).nativeScene
  const owned = props.syntaxStyle ? undefined : generateSyntax(props.theme, props.headings, props.theme.markdown.codeBlock, nativeScene)
  onCleanup(() => {
    if (owned) void renderer.idle().then(() => owned.destroy())
  })
  let codeRef: CodeRenderable | undefined
  const updateHandler = () => {
    if (!codeRef) return
    const handler: OnChunksCallback = (chunks, context) => {
      const ranges = props.find?.()
      if (!ranges?.length) return chunks
      return applyFindToCodeChunks(chunks, context.sourceRanges, ranges, resolveFindTheme(props.theme))
    }
    codeRef.onChunks = handler
  }
  createEffect(() => {
    // Reassigning the handler invalidates OpenTUI's async highlight pass so
    // find marks follow query and active-match changes after highlighting.
    props.find?.()
    resolveFindTheme(props.theme)
    updateHandler()
  })
  return (
    <box
      width="100%"
      flexDirection="column"
      flexShrink={0}
      border
      borderStyle="rounded"
      borderColor={frameBorderColor(props.theme)}
      paddingLeft={1}
      paddingRight={1}
    >
      <code
        ref={(renderable) => {
          codeRef = renderable
          updateHandler()
        }}
        content={props.content}
        filetype={resolveCodeFiletype(props.language) ?? "plaintext"}
        syntaxStyle={props.syntaxStyle ?? owned!}
        fg={props.theme.markdown.codeBlock}
        bg={props.theme.background.base}
        conceal={false}
        drawUnstyledText={true}
        streaming={false}
        width="100%"
      />
    </box>
  )
}
