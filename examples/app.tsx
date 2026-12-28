import { createCliRenderer, type CliRenderer, type ScrollBoxRenderable } from "@opentui/core"
import { render } from "@opentui/solid"
import { createSignal, onCleanup, Show } from "solid-js"
import path from "node:path"
import {
  loadRendererConfig,
  MarkdownRenderer,
  resolveRendererTheme,
  StatusLine,
  useCanvasGraphics,
  type FrameConfig,
  type MarkdownConfig,
  type StatusLineState,
} from "../src"

const renderer = await createCliRenderer({})
const requested = process.argv[2] ?? "plain.md"
if (!/^[a-z-]+\.md$/.test(requested)) throw new Error("Example must be a Markdown filename")
const file = path.join(import.meta.dir, requested)
if (!file.startsWith(`${import.meta.dir}${path.sep}`)) throw new Error("Example must be inside the examples directory")
const content = await Bun.file(file).text()
const config = loadRendererConfig(undefined, import.meta.dir)

// The frame fixture shows the props API winning over the config file: it asks
// for a window of its own style, aligned to the right.
const frame: FrameConfig | undefined = requested === "frame.md"
  ? {
      enabled: true,
      width: 88,
      align: "right",
      style: "double",
      paddingX: 2,
      title: "frame.md",
      titleAlign: "center",
    }
  : undefined

const onExit = () => {
  renderer.destroy()
  process.exit(0)
}

function Demo(props: {
  readonly renderer: CliRenderer
  readonly content: string
  readonly title: string
  readonly assetBase: string
  readonly cwd: string
  readonly config: MarkdownConfig
  readonly frame?: FrameConfig
  readonly onExit: () => void
}) {
  const theme = resolveRendererTheme(props.renderer, { config: props.config, cwd: props.cwd })
  const graphics = useCanvasGraphics(props.renderer)
  const [position, setPosition] = createSignal("1/1")
  let scroll: ScrollBoxRenderable | undefined

  const timer = setInterval(() => {
    if (!scroll) return
    const total = Math.max(0, scroll.scrollHeight - scroll.viewport.height)
    const top = Math.min(total, Math.max(0, scroll.scrollTop))
    setPosition(`${top + 1}/${total + 1}`)
  }, 200)
  onCleanup(() => clearInterval(timer))

  const onKeypress: Parameters<typeof props.renderer.keyInput.on<"keypress">>[1] = (key) => {
    if ((key.ctrl && !key.shift && key.name === "c") || (!key.ctrl && key.name === "q")) {
      key.preventDefault()
      props.onExit()
    }
  }
  props.renderer.keyInput.on("keypress", onKeypress)
  onCleanup(() => props.renderer.keyInput.off("keypress", onKeypress))

  const themeName = props.config.theme?.name ?? "light"
  const state = (): StatusLineState => ({
    title: props.title,
    mode: `theme:${themeName}`,
    protocol: graphics.protocol(),
    cell: graphics.cell() ? `${graphics.cell()!.width}x${graphics.cell()!.height}` : undefined,
    position: position(),
    hint: "q:quit",
  })

  return (
    <box width="100%" height="100%" flexDirection="column" backgroundColor={theme.background.base}>
      <scrollbox
        ref={(element) => {
          scroll = element
        }}
        width="100%"
        flexGrow={1}
        contentOptions={{ paddingLeft: 1, paddingRight: 1, paddingTop: 1, paddingBottom: 1 }}
      >
        <MarkdownRenderer
          content={() => props.content}
          renderer={props.renderer}
          assetBase={() => props.assetBase}
          config={() => props.config}
          frame={props.frame}
          cwd={props.cwd}
          discoverConfig={false}
        />
      </scrollbox>
      <Show when={props.config.statusline?.enabled !== false}>
        <StatusLine
          theme={theme}
          state={state}
          fields={props.config.statusline?.fields}
          separator={props.config.statusline?.separator}
          border={props.config.statusline?.border ?? "top"}
          style={props.config.statusline?.style}
          highlight={props.config.statusline?.highlight}
        />
      </Show>
    </box>
  )
}

await render(() => (
  <Demo
    renderer={renderer}
    content={content}
    title={requested}
    assetBase={import.meta.dir}
    cwd={import.meta.dir}
    config={config}
    frame={frame}
    onExit={onExit}
  />
), renderer)
