/**
 * Potion Sort's palette: every colour has its own pattern, and no two colours
 * are close enough to be taken for each other (#199).
 *
 *   npx tsx potion-sort/palette_test.ts
 */
import { POTION_PALETTE, colorDistance, type PaletteEntry } from './palette'
import { POTION_COLORS, type PotionColor } from './puzzle'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

/**
 * Of the eight colours shipped before indigo, crimson and rose are the closest
 * pair, at 11.0. A ninth colour must not come much closer than that to any.
 */
const MIN_DISTANCE = 10

function closestPair(palette: Record<PotionColor, PaletteEntry>): {
  distance: number
  pair: string
} {
  let distance = Infinity
  let pair = ''
  for (let i = 0; i < POTION_COLORS.length; i++) {
    for (let j = i + 1; j < POTION_COLORS.length; j++) {
      const a = POTION_COLORS[i]
      const b = POTION_COLORS[j]
      const d = colorDistance(palette[a].base, palette[b].base)
      if (d < distance) {
        distance = d
        pair = `${a}/${b}`
      }
    }
  }
  return { distance, pair }
}

const repeatedPatterns = (palette: Record<PotionColor, PaletteEntry>) => {
  const seen = new Map<string, PotionColor>()
  const repeats: string[] = []
  for (const color of POTION_COLORS) {
    const pattern = palette[color].pattern
    const prev = seen.get(pattern)
    if (prev) repeats.push(`${prev}/${color}=${pattern}`)
    seen.set(pattern, color)
  }
  return repeats
}

console.log('\n### potion sort palette ###\n')

check(
  'the palette has nine colours, each with an entry',
  POTION_COLORS.length === 9 &&
    POTION_COLORS.every((c) => POTION_PALETTE[c] !== undefined),
  `${POTION_COLORS.length} colours`,
)

check(
  "every entry's hex is its base colour",
  POTION_COLORS.every(
    (c) => POTION_PALETTE[c].hex === parseInt(POTION_PALETTE[c].base.slice(1), 16),
  ),
)

{
  const repeats = repeatedPatterns(POTION_PALETTE)
  check(
    'every colour carries its own pattern, for colourblind players',
    repeats.length === 0,
    repeats.length ? repeats.join(', ') : `${POTION_COLORS.length} patterns`,
  )
}

{
  const { distance, pair } = closestPair(POTION_PALETTE)
  check(
    `no two colours are closer than ${MIN_DISTANCE} (OKLab x100)`,
    distance >= MIN_DISTANCE,
    `closest ${pair} at ${distance.toFixed(1)}`,
  )
}

// --- Controls ---------------------------------------------------------------

{
  // An indigo drawn as a slightly deeper azure is the mistake to catch.
  const nearAzure = {
    ...POTION_PALETTE,
    indigo: { ...POTION_PALETTE.indigo, base: '#2a72e6', hex: 0x2a72e6 },
  }
  const { distance, pair } = closestPair(nearAzure)
  check(
    'control: an indigo close to azure fails the distance check',
    distance < MIN_DISTANCE,
    `closest ${pair} at ${distance.toFixed(1)}`,
  )
}

{
  const reusedWaves = {
    ...POTION_PALETTE,
    indigo: { ...POTION_PALETTE.indigo, pattern: 'waves' as const },
  }
  check(
    "control: an indigo reusing emerald's waves fails the pattern check",
    repeatedPatterns(reusedWaves).length === 1,
    repeatedPatterns(reusedWaves).join(', '),
  )
}

console.log(ok ? '\nALL POTION SORT PALETTE CHECKS PASS\n' : '\nPOTION SORT PALETTE CHECKS FAILED\n')
process.exit(ok ? 0 : 1)
