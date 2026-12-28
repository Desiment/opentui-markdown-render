import { RGBA } from "@opentui/core"
import type { FindTheme, ThemeMode } from "./types"

// Mixes `over` into `base` with the given weight. The result is opaque, so a
// tint computed this way can be used as a solid background.
export function mixColors(over: RGBA, base: RGBA, ratio: number): RGBA {
  const weight = Math.min(Math.max(ratio, 0), 1)
  const [overR, overG, overB] = over.toInts()
  const [baseR, baseG, baseB] = base.toInts()
  const channel = (from: number, to: number) => Math.round(to + (from - to) * weight)
  return RGBA.fromInts(channel(overR, baseR), channel(overG, baseG), channel(overB, baseB), 255)
}

export type FindThemeSource = {
  readonly mode: ThemeMode
  readonly accent: RGBA
  readonly background: { readonly base: RGBA }
}

// The highlight backgrounds stay close to the page surface: a soft tint for
// every match and a stronger one for the active match.
export function deriveFindTheme(theme: FindThemeSource): FindTheme {
  const match = theme.mode === "light" ? 0.2 : 0.24
  const active = theme.mode === "light" ? 0.38 : 0.46
  return {
    match: mixColors(theme.accent, theme.background.base, match),
    active: mixColors(theme.accent, theme.background.base, active),
  }
}

export function resolveFindTheme(theme: FindThemeSource & { readonly find?: FindTheme }): FindTheme {
  return theme.find ?? deriveFindTheme(theme)
}
