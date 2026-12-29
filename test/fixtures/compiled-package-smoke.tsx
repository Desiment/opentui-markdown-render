import { testRender, useRenderer } from "@opentui/solid"
import path from "node:path"

const { MarkdownRenderer, findDocumentText } = await import("../../dist/index.js") as unknown as typeof import("../../src")
const core = await import("../../dist/core.js") as unknown as typeof import("../../src/core")

const parsed = core.parseDocument("# Parity\n\nOpaque fixture")
const fromRoot = findDocumentText(parsed, "Parity")
const fromCore = core.findDocumentText(parsed, "opaque")
if (fromRoot.length !== 1 || fromRoot[0]?.unit !== 0 || fromRoot[0]?.start !== 0) {
  throw new Error("Compiled package findDocumentText export failed")
}
if (fromCore.length !== 1 || fromCore[0]?.unit !== 1) {
  throw new Error("Compiled core findDocumentText export failed")
}

function Document() {
  const renderer = useRenderer()
  return (
    <MarkdownRenderer
      content={() => "![Opaque fixture](assets/opaque.png)"}
      renderer={renderer}
      assetBase={() => path.resolve(import.meta.dir, "../../examples")}
      discoverConfig={false}
      find={{ query: "Opaque" }}
    />
  )
}

const setup = await testRender(() => <Document />, { width: 60, height: 20 })
await setup.renderOnce()
await new Promise((resolve) => setTimeout(resolve, 250))
await setup.renderOnce()
if (setup.captureCharFrame().includes("Could not render image")) throw new Error("Compiled package failed to render image")
console.log("compiled package image ok")
process.exit(0)
