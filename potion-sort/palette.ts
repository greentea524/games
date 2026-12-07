/**
 * Potion Sort's liquid colours and the pattern each one carries for
 * colourblind players (#190, #199).
 *
 * Pure data with no `three` import, so `palette_test.ts` can hold the colours
 * apart and the patterns unique under `tsx`. `flasks.ts` draws the textures.
 */
import type { PotionColor } from './puzzle'

export type PatternKind =
  | 'bands'
  | 'diagonal'
  | 'dots'
  | 'waves'
  | 'diamonds'
  | 'vertical'
  | 'cross'
  | 'stars'
  | 'chevron'

export interface PaletteEntry {
  readonly base: string
  readonly accent: string
  readonly hex: number
  readonly pattern: PatternKind
}

export const POTION_PALETTE: Record<PotionColor, PaletteEntry> = {
  crimson: { base: '#d93644', accent: '#ffb3ba', hex: 0xd93644, pattern: 'bands' },
  azure: { base: '#2584f4', accent: '#a8d8ff', hex: 0x2584f4, pattern: 'diagonal' },
  amber: { base: '#eab324', accent: '#fff4b8', hex: 0xeab324, pattern: 'dots' },
  emerald: { base: '#20bf55', accent: '#b7f7cc', hex: 0x20bf55, pattern: 'waves' },
  violet: { base: '#9d4edd', accent: '#e7c6ff', hex: 0x9d4edd, pattern: 'diamonds' },
  coral: { base: '#f76b35', accent: '#ffd0ba', hex: 0xf76b35, pattern: 'vertical' },
  teal: { base: '#12b5a6', accent: '#a3f7ed', hex: 0x12b5a6, pattern: 'cross' },
  rose: { base: '#e84393', accent: '#ffc7e3', hex: 0xe84393, pattern: 'stars' },
  // Darker than azure and bluer than violet, so it sits clear of both (#199).
  indigo: { base: '#4338ca', accent: '#c9c6ff', hex: 0x4338ca, pattern: 'chevron' },
}

function srgbToLinear(channel: number): number {
  const c = channel / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** Converts a `#rrggbb` colour to OKLab `[L, a, b]`. */
export function toOklab(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  const r = srgbToLinear((n >> 16) & 255)
  const g = srgbToLinear((n >> 8) & 255)
  const b = srgbToLinear(n & 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

/** Perceptual distance between two colours, in OKLab units times 100. */
export function colorDistance(a: string, b: string): number {
  const [l1, a1, b1] = toOklab(a)
  const [l2, a2, b2] = toOklab(b)
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2) * 100
}
