// Colour arithmetic for the checks that hold a palette to rules: mixing in
// linear light, WCAG luminance and contrast, and perceptual distance (#197).
//
// Pure, so a `*_test.ts` can import it under tsx. `tilt-maze/terrain.ts` and
// `potion-sort/palette.ts` carry their own copies from before this file; new
// work should import these.

/** One channel of a 0xRRGGBB colour, in linear light. */
function channel(n: number, shift: number): number {
  const c = ((n >> shift) & 255) / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** Two colours mixed in linear light, `t` of the way from `a` to `b`. */
export function mix(a: number, b: number, t: number): number {
  const out = [16, 8, 0].map((shift) => {
    const v = channel(a, shift) * (1 - t) + channel(b, shift) * t
    const c = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055
    return Math.round(Math.max(0, Math.min(1, c)) * 255)
  })
  return (out[0] << 16) | (out[1] << 8) | out[2]
}

/** WCAG relative luminance. */
export function luminance(colour: number): number {
  return 0.2126 * channel(colour, 16) + 0.7152 * channel(colour, 8) + 0.0722 * channel(colour, 0)
}

/** WCAG contrast ratio, 1 to 21. */
export function contrast(a: number, b: number): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** Perceptual distance in OKLab, times 100. */
export function distance(a: number, b: number): number {
  const lab = (n: number) => {
    const r = channel(n, 16)
    const g = channel(n, 8)
    const b = channel(n, 0)
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ]
  }
  const [l1, a1, b1] = lab(a)
  const [l2, a2, b2] = lab(b)
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2) * 100
}

/** An `[r, g, b]` triple as 0xRRGGBB. */
export const rgb = ([r, g, b]: readonly [number, number, number]): number => (r << 16) | (g << 8) | b
