# OpenTUI Markdown Render

[![CI](https://github.com/Desiment/opentui-markdown-render/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/Desiment/opentui-markdown-render/actions/workflows/verify.yml)

> [!WARNING]
> The code in this repository is 100% AI-slop. I disclaim any responsibility for the functionality of this code. I also do not accept pull requests for this repository. You are welcome to open issues if you find any bugs, but it is unlikely that I will fix them. If you would like to develop this project into something more substantial, please let me know by opening an issue.

`opentui-markdown-render` is a Markdown renderer for [OpenTUI](https://github.com/anomalyco/opentui) and Solid. It turns Markdown into a terminal-native document with tables, syntax-highlighted code, Mermaid diagrams, local images, animated GIFs, and optional LaTeX-style mathematics.

![A mixed Markdown document rendered in OpenTUI, including a table, Mermaid flowchart, inline math, display math, frame, and status line](assets/overview.png)

## Why this renderer exists

Terminal UIs usually have to choose between displaying Markdown as plain text and embedding a web renderer that does not understand terminal layout. This package keeps the document in the OpenTUI layout model instead:

- paragraphs, headings, lists, quotes, links, emphasis, code, rules, and task lists;
- inline and display math, rendered in-process with terminal image protocols (Kitty gives the sharpest output);
- Mermaid flowcharts, sequence diagrams, state diagrams, Gantt charts, timelines, Git graphs, and class diagrams;
- content-sized tables with optional horizontal scrolling;
- local PNG, JPEG, WebP, and animated GIF assets;
- configurable themes, heading styles, frames, status lines, image limits, and Mermaid layout;
- a parser-only `core` entry point for hosts that need their own view or document pipeline;
- source ranges and render units for selection, comments, review tools, and overlays owned by the host;
- literal find-in-document matching plus an optional reactive `find` highlight prop.

The renderer uses OpenTUI primitives rather than OpenTUI's built-in Markdown parser. Math is rasterized by the native addon using MiTeX and Typst; the renderer does not start a system LaTeX or Typst process.

The standalone `otmd` terminal viewer and CLI live in the separate [`opentui-markdown-reader`](https://www.npmjs.com/package/opentui-markdown-reader) package, which composes this library.

## See it in action

### Themes and layout configuration

Themes, heading styles, frames, tables, and class-diagram layout are configured through JSON/JSONC files and runtime props. The published renderer package ships only the bundled `light` theme; optional repository themes such as `dark`, `solarized-light`, and `solarized-dark` must be copied into the user's XDG theme directory before use. The standalone `otmd` viewer lists `light` plus those valid user-installed themes in its live configuration panel for switching themes and adjusting layout without restarting.

![Switching themes and layout settings from the OpenTUI configuration panel](assets/themes.gif)

### Typeset mathematics

Inline formulas participate in normal text layout, while display formulas use display style with large operators and limits. Rendering happens in-process through MiTeX and Typst.

![Inline and display mathematics rendered inside an OpenTUI Markdown document](assets/math.png)

### Terminal-native Mermaid diagrams

Supported Mermaid families are parsed and laid out as terminal diagrams rather than browser SVG. Unsupported syntax remains a readable source fence.

![Flowcharts and supported node shapes rendered as terminal-native Mermaid diagrams](assets/mermaid.png)

### Local images and animated GIFs

Local assets are decoded below the configured asset root, fitted to terminal cells, and composited against the active background. GIF timing and transparency are retained.

![Local images and an animated GIF rendered inside the OpenTUI document viewer](assets/images.gif)

## Quick start

### Try the repository demo

The repository contains a minimal library-host demo and focused Markdown fixtures. The demo needs Bun, and the native math addon needs a Rust toolchain when building locally.

```sh
bun install
bun run generate:examples
bun run build:native
bun run demo:all
```

The demo accepts a fixture name as a command-line argument:

```sh
bun run demo:plain
bun run demo:math
bun run demo:mermaid
bun run demo:images
bun run demo:frame
```

The example host mounts `MarkdownRenderer` inside a scrollbox, loads `examples/opentui-markdown-render.jsonc`, and shows a status line with the file name, theme mode, graphics protocol, cell dimensions, and scroll position. Press `q` or `Ctrl+C` to exit. The example is intentionally minimal; the standalone `otmd` viewer in `opentui-markdown-reader` adds the runtime configuration panel, quit confirmation, and clipboard selection copy.

See [Examples and demo fixtures](examples/README.md) for the complete fixture matrix and [Getting started](docs/getting-started.md) for a step-by-step walkthrough.

### Standalone `otmd` viewer

The standalone terminal viewer and CLI are provided by the separate `opentui-markdown-reader` package, not by this library package:

```sh
npm install -g opentui-markdown-reader
# or: bun add -g opentui-markdown-reader

otmd README.md
```

Bun is still required at runtime. See the `opentui-markdown-reader` package for CLI options, viewer controls, clipboard handling, and standalone configuration notes.

### Install in an OpenTUI application

```sh
bun add opentui-markdown-render @opentui/core @opentui/solid solid-js
```

`@opentui/core`, `@opentui/solid`, and `solid-js` are peer dependencies. The package currently targets Bun 1.4+, OpenTUI 0.5.12+, and Solid 1.9+. Native prebuild coverage is currently Linux x64 with glibc.

### Configuration discovery

With automatic discovery enabled, the nearest project configuration wins. The
loader checks `opentui-markdown-render.jsonc` and then
`opentui-markdown-render.json` while walking from the current working directory
up through its parents. If no project file exists, it checks the XDG user
configuration directory:

```text
$XDG_CONFIG_HOME/otmd/config.jsonc  # or ~/.config when XDG_CONFIG_HOME is unset
$XDG_CONFIG_HOME/otmd/config.json
```

Pass `configPath` to `MarkdownRenderer` (or `--config PATH` to the standalone
`otmd` CLI from `opentui-markdown-reader`) to select a file explicitly. Embedded
hosts can pass `discoverConfig={false}` when they own configuration themselves.

Themes are complete JSON/JSONC files. The published renderer package ships only
`light`; other themes remain as JSON files in the repository. Copy one to
`$XDG_CONFIG_HOME/otmd/themes` (or `~/.config/otmd/themes` when XDG is unset),
then select it with the configuration below (the standalone `otmd` viewer also
lists valid user themes in its configuration panel):

```jsonc
{
  "theme": { "name": "dark" }
}
```

For example, copy [`themes/dark.json`](themes/dark.json) before selecting `dark`.
The repository includes [`themes/example.jsonc`](themes/example.jsonc), a fully
commented template showing every theme setting. Copy it to
`~/.config/otmd/themes/my-theme.jsonc` and select it with
`{ "theme": { "name": "my-theme" } }`.

The smallest useful component looks like this:

```tsx
import { createCliRenderer } from "@opentui/core"
import { render } from "@opentui/solid"
import { MarkdownRenderer } from "opentui-markdown-render"

const renderer = await createCliRenderer({})

render(
  () => (
    <MarkdownRenderer
      content={() => "# Hello\n\nProbability is $P(A \\mid B)$."}
      renderer={renderer}
    />
  ),
  renderer,
)
```

`content` and `document` are reactive accessors. Pass exactly one of them. Use `content` when the renderer should parse Markdown itself, or pass a `parseDocument` result when the host already owns parsing or caching:

```tsx
import { MarkdownRenderer, parseDocument } from "opentui-markdown-render"

const document = parseDocument(markdown)

<MarkdownRenderer
  document={() => document}
  renderer={renderer}
/>
```

The component measures the area assigned by its parent. Put it inside an OpenTUI `scrollbox` when the host owns vertical scrolling, and use `assetBase` for local images.

## What the output supports

| Input | Terminal output |
| --- | --- |
| Markdown headings and emphasis | Styled text with per-level colour, attributes, and spacing |
| Fenced code | Rounded Unicode-framed code blocks with language-aware highlighting where supported |
| Tables | Content-sized terminal tables; wide tables can pan horizontally |
| `$inline$`, `$$display$$`, `\(inline\)`, `\[display\]` | In-process math images; quality depends on the terminal image protocol |
| Mermaid fences | Native terminal diagrams for the supported diagram families |
| Local PNG/JPEG/WebP/GIF | Terminal images with size limits and GIF frame timing |
| Links | Labels retain their `href`; terminals without hyperlinks show the target as text |
| Unsupported content | A readable source-oriented fallback rather than a silently missing block |

The renderer is deliberately not a browser. HTML is displayed literally, network image URLs are rejected, and unsupported Mermaid syntax remains a code fence. See [Features and supported Markdown](docs/features.md), [Mermaid support](docs/MERMAID_SUPPORT.md), and [Fallbacks and limitations](docs/features.md#fallbacks-and-limitations).

## Documentation

Start with the page that matches the task:

- [Documentation index](docs/README.md) — all guides and reference pages.
- [Getting started](docs/getting-started.md) — installation, demo setup, first integration, and host layout.
- [Configuration](docs/CONFIGURATION.md) — JSON/JSONC discovery, themes, frames, tables, headings, images, Mermaid, and status lines.
- [API reference](docs/api.md) — public exports, component props, document types, helpers, and host-owned state.
- [Integration recipes](docs/recipes.md) — streaming, cached documents, themes, status lines, frames, and overlays.
- [Features and supported Markdown](docs/features.md) — rendering behaviour, math, images, tables, links, source preservation, and fallbacks.
- [Mermaid support matrix](docs/MERMAID_SUPPORT.md) — rendered, ignored, approximated, and unsupported syntax by family.
- [Troubleshooting](docs/troubleshooting.md) — work through common native, terminal, image, config, and layout problems.
- [Architecture](docs/architecture.md) — parser, layout, view, native math, media, and host boundaries.
- [Development](docs/development.md) — verification, native builds, fixtures, tests, and documentation captures.
- [Examples](examples/README.md) — runnable fixtures that act as executable documentation.

## Important constraints

- The release target is currently Linux x64 with glibc. Other platforms can still render text and leave formula source readable when a native prebuild is unavailable.
- Kitty graphics gives the best math quality; the image pipeline also supports Sixel and block-character output when available. Missing native math or failed conversion leaves the original LaTeX source readable.
- The native addon is in-process Rust code containing MiTeX, Typst, embedded fonts, and PNG rasterization. It does not invoke system LaTeX, TeX Live, Typst, or an external rasterizer.
- Local images are resolved below `assetBase`; network URLs and paths that escape that root are refused.
- Mermaid support is an intentional subset of Mermaid, not a compatibility claim for the full upstream grammar.
- The library does not own selection, comments, persistent IDs, or scrolling state. Hosts use `renderUnit`, source ranges, and their own state for those features.

## Development

```sh
bun install
bun run verify
```

`verify` builds the native addon, runs TypeScript type checking, runs the Bun test suite, and runs the Rust tests. See [Development](docs/development.md) before changing parser behaviour, native math, fixtures, or documentation captures.

## License

The project is released under the [MIT License](LICENSE). The native math pipeline includes MiTeX; its notice is included in [`NOTICE`](NOTICE).
