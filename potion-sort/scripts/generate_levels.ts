/**
 * Offline generator for Potion Sort's levels 16–100 (#199).
 *
 *   npx tsx potion-sort/scripts/generate_levels.ts          rewrite levels.ts
 *   npx tsx potion-sort/scripts/generate_levels.ts --check  fail if it would change
 *
 * Each level is found to a plan: a name, a tier, a number of colors and of
 * empty flasks. Candidate boards are dealt from a seed by level number, so a
 * run always writes the same campaign. A board is kept only if the solver
 * clears it within `SOLVE_BUDGET` states, its difficulty score lands in its
 * tier and its chapter's window, and it is not another level with its flasks
 * moved or its colors renamed. `puzzle_test.ts` checks every one of those
 * things again on what was written; this script only does the searching.
 *
 * Levels 1–15 are not touched: they were written by hand and players' saves
 * carry over through them.
 *
 * A node script, so it is excluded from `tsconfig.app.json` like
 * `cart-crate/scripts`.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CHAPTERS, COLOR_LEGEND, LEVELS, SOLVE_BUDGET } from '../levels'
import {
  FLASK_CAPACITY,
  POTION_COLORS,
  TIER_BANDS,
  boardShape,
  evaluateDifficulty,
  isFlaskComplete,
  sameBoard,
  solvePuzzle,
  validateLayout,
  type Difficulty,
  type Flask,
  type PotionColor,
} from '../puzzle'

const HANDWRITTEN = 15

type Tier = 'E' | 'M' | 'H'
const TIER: Record<Tier, Difficulty> = { E: 'easy', M: 'medium', H: 'hard' }

/** [name, tier, colors, empty flasks], levels 16–100 in order. */
const PLAN: ReadonlyArray<readonly [string, Tier, number, number]> = [
  // Alchemist's Shelf, L16–35
  ['Salve', 'E', 6, 2],
  ['Balm', 'M', 7, 2],
  ['Cordial', 'M', 7, 2],
  ['Philter', 'H', 7, 1],
  ['Ampoule', 'E', 6, 2],
  ['Flagon', 'M', 7, 2],
  ['Retort', 'H', 7, 2],
  ['Pestle', 'E', 7, 2],
  ['Mortar', 'M', 7, 2],
  ['Phial', 'H', 8, 2],
  ['Essence', 'E', 7, 2],
  ['Extract', 'M', 8, 2],
  ['Syrup', 'M', 8, 2],
  ['Brew', 'H', 7, 1],
  ['Nostrum', 'E', 7, 2],
  ['Remedy', 'M', 8, 2],
  ['Poultice', 'H', 8, 2],
  ['Lotion', 'E', 7, 2],
  ['Ointment', 'M', 8, 2],
  ['Decoction', 'H', 8, 1],
  // Grand Distillery, L36–60. Indigo first appears on L40, an easy breather.
  ['Condenser', 'E', 8, 2],
  ['Coil', 'M', 8, 2],
  ['Spirit', 'M', 8, 2],
  ['Ferment', 'H', 8, 2],
  ['Cask', 'E', 9, 2],
  ['Mash', 'M', 8, 2],
  ['Wort', 'H', 8, 1],
  ['Reflux', 'E', 8, 2],
  ['Steam', 'M', 9, 2],
  ['Ember', 'M', 8, 2],
  ['Furnace', 'H', 9, 2],
  ['Bellows', 'E', 8, 2],
  ['Athanor', 'M', 9, 2],
  ['Kiln', 'H', 8, 1],
  ['Flux', 'E', 9, 2],
  ['Cinder', 'M', 9, 2],
  ['Smoke', 'M', 8, 2],
  ['Filtrate', 'H', 9, 2],
  ['Residue', 'E', 8, 2],
  ['Sediment', 'M', 9, 2],
  ['Siphon', 'H', 8, 1],
  ['Funnel', 'E', 9, 2],
  ['Beaker', 'M', 9, 2],
  ['Carboy', 'M', 9, 2],
  ['Cucurbit', 'H', 9, 1],
  // Master Apothecary, L61–85
  ['Panacea', 'E', 8, 2],
  ['Antidote', 'M', 9, 2],
  ['Theriac', 'H', 8, 2],
  ['Physic', 'E', 9, 2],
  ['Simple', 'M', 9, 2],
  ['Herbal', 'H', 9, 2],
  ['Compound', 'E', 9, 2],
  ['Dram', 'M', 9, 2],
  ['Scruple', 'H', 8, 1],
  ['Grain', 'E', 9, 2],
  ['Measure', 'M', 9, 2],
  ['Electuary', 'H', 9, 2],
  ['Lozenge', 'E', 9, 2],
  ['Pastille', 'M', 9, 2],
  ['Cachet', 'M', 9, 2],
  ['Bolus', 'H', 9, 1],
  ['Tablet', 'E', 9, 2],
  ['Capsule', 'M', 9, 2],
  ['Gargle', 'H', 9, 2],
  ['Drops', 'E', 9, 2],
  ['Linctus', 'M', 9, 2],
  ['Liniment', 'H', 8, 1],
  ['Plaster', 'E', 9, 2],
  ['Cerate', 'M', 9, 2],
  ['Mithridate', 'H', 9, 1],
  // Philosopher's Vault, L86–100
  ['Azoth', 'E', 9, 2],
  ['Mercury', 'M', 9, 2],
  ['Sulfur', 'H', 9, 2],
  ['Salt', 'E', 9, 2],
  ['Aether', 'H', 9, 1],
  ['Luna', 'E', 9, 2],
  ['Sol', 'M', 9, 2],
  ['Nigredo', 'H', 9, 2],
  ['Albedo', 'E', 9, 2],
  ['Citrinitas', 'H', 9, 1],
  ['Rubedo', 'E', 9, 2],
  ['Rebis', 'M', 9, 2],
  ['Ouroboros', 'H', 9, 2],
  ['Lapis', 'E', 9, 2],
  ['Magnum Opus', 'H', 9, 1],
]

/**
 * How a color's four layers are cut before the pieces are shuffled. Whole
 * pairs make an easy board, single layers a hard one.
 */
const CUTS: Record<string, readonly number[]> = {
  pairs: [2, 2],
  pairSingles: [2, 1, 1],
  threeOne: [3, 1],
  singles: [1, 1, 1, 1],
}

/** Each tier's mixes of cuts; a candidate draws one, then a cut per color. */
const MIXES: Record<Difficulty, ReadonlyArray<Readonly<Record<string, number>>>> = {
  easy: [{ pairs: 1 }, { pairs: 6, threeOne: 1 }],
  medium: [
    { pairs: 2, pairSingles: 2, singles: 1 },
    { pairs: 1, pairSingles: 2, singles: 2 },
    { pairs: 1, threeOne: 1, pairSingles: 2, singles: 1 },
  ],
  hard: [{ singles: 1 }, { pairSingles: 1, singles: 2 }],
}

const MAX_ATTEMPTS = 20_000

/**
 * The score each chapter aims for within a tier's band, by chapter index.
 * They rise so that each chapter is harder on average than the one before.
 * Chapter 0 is handwritten and has no window.
 */
const WINDOWS: Record<Difficulty, ReadonlyArray<readonly [number, number]>> = {
  easy: [[0, 0], [20, 36], [24, 36], [26, 36], [28, 36]],
  medium: [[0, 0], [54, 70], [60, 76], [68, 82], [72, 85]],
  hard: [[0, 0], [106, 200], [112, 200], [118, 200], [122, 200]],
}

function fnv1a(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick<T>(rand: () => number, items: readonly T[]): T {
  return items[Math.floor(rand() * items.length)]
}

function pickWeighted(rand: () => number, weights: Readonly<Record<string, number>>): string {
  const keys = Object.keys(weights)
  let r = rand() * keys.reduce((sum, k) => sum + weights[k], 0)
  for (const k of keys) {
    r -= weights[k]
    if (r < 0) return k
  }
  return keys[keys.length - 1]
}

/** Deals one candidate: cut each color, shuffle the pieces, pour them in. */
function deal(
  rand: () => number,
  colors: number,
  empties: number,
  tier: Difficulty,
): Flask[] {
  const mix = pick(rand, MIXES[tier])
  const pieces: PotionColor[][] = []
  for (const color of POTION_COLORS.slice(0, colors)) {
    for (const size of CUTS[pickWeighted(rand, mix)]) {
      pieces.push(new Array<PotionColor>(size).fill(color))
    }
  }
  for (let i = pieces.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    const tmp = pieces[i]
    pieces[i] = pieces[j]
    pieces[j] = tmp
  }
  const stream = pieces.flat()
  const flasks: Flask[] = []
  for (let f = 0; f < colors; f++) {
    flasks.push(stream.slice(f * FLASK_CAPACITY, (f + 1) * FLASK_CAPACITY))
  }
  for (let e = 0; e < empties; e++) flasks.push([])
  return flasks
}

const CODE = new Map<PotionColor, string>(
  Object.entries(COLOR_LEGEND).map(([code, color]) => [color, code]),
)

function encode(flasks: readonly Flask[]): string[] {
  return flasks.map((flask) => flask.map((c) => CODE.get(c)!).join(''))
}

interface Found {
  readonly name: string
  readonly tier: Difficulty
  readonly colors: number
  readonly spec: readonly string[]
  readonly score: number
}

function generate(): Found[] {
  if (LEVELS.length < HANDWRITTEN) throw new Error('levels.ts lost its handwritten levels')
  if (HANDWRITTEN + PLAN.length !== 100) {
    throw new Error(`plan has ${PLAN.length} levels, wants ${100 - HANDWRITTEN}`)
  }

  const kept: Flask[][] = LEVELS.slice(0, HANDWRITTEN).map((l) => l.flasks.map((f) => [...f]))
  const shapes = new Map<string, Flask[][]>()
  for (const board of kept) {
    const shape = boardShape(board)
    shapes.set(shape, [...(shapes.get(shape) ?? []), board])
  }

  const found: Found[] = []
  for (let p = 0; p < PLAN.length; p++) {
    const index = HANDWRITTEN + p
    const [name, tierCode, colors, empties] = PLAN[p]
    const tier = TIER[tierCode]
    const chapter = CHAPTERS.findIndex(
      (c) => index >= c.start && index < c.start + c.count,
    )
    const [lo, hi] = WINDOWS[tier][chapter]

    let accepted: Flask[] | null = null
    let score = 0
    for (let attempt = 0; attempt < MAX_ATTEMPTS && !accepted; attempt++) {
      const rand = mulberry32(fnv1a(`potion-sort-campaign-v1:${index + 1}:${attempt}`))
      const board = deal(rand, colors, empties, tier)
      if (validateLayout(board) !== null) continue
      if (board.some((f) => isFlaskComplete(f))) continue

      const solved = solvePuzzle(board, { maxStates: SOLVE_BUDGET })
      if (!solved.solvable || solved.moves.length < colors) continue

      const m = evaluateDifficulty(board)
      const band = TIER_BANDS[tier]
      if (m.score < Math.max(lo, band.min) || m.score > Math.min(hi, band.max)) continue
      if (m.deadlockRate < band.minDeadlock || m.deadlockRate > band.maxDeadlock) continue

      const shape = boardShape(board)
      if ((shapes.get(shape) ?? []).some((other) => sameBoard(board, other))) continue

      accepted = board
      score = m.score
      shapes.set(shape, [...(shapes.get(shape) ?? []), board])
    }
    if (!accepted) {
      throw new Error(
        `L${index + 1} ${name}: no ${tier} board with ${colors} colors and ${empties} empty in ${MAX_ATTEMPTS} attempts`,
      )
    }
    kept.push(accepted)
    found.push({ name, tier, colors, spec: encode(accepted), score })
    console.log(
      `L${index + 1} ${name.padEnd(11)} ${tier.padEnd(6)} ${colors}c ${empties}e  score ${score}`,
    )
  }
  return found
}

function render(found: readonly Found[]): string {
  const lines: string[] = []
  for (let p = 0; p < found.length; p++) {
    const index = HANDWRITTEN + p
    const chapter = CHAPTERS.findIndex((c) => c.start === index)
    if (chapter >= 0) {
      const c = CHAPTERS[chapter]
      lines.push(`  // ${c.name}, L${c.start + 1}–${c.start + c.count}`)
    }
    const f = found[p]
    const spec = f.spec.map((s) => `'${s}'`).join(', ')
    lines.push(
      `  { name: ${JSON.stringify(f.name).replace(/"/g, "'")}, colors: ${f.colors}, difficulty: '${f.tier}',`,
      `    spec: [${spec}] },`,
    )
  }
  return lines.join('\n')
}

const BEGIN = '  // BEGIN GENERATED LEVELS — npx tsx potion-sort/scripts/generate_levels.ts'
const END = '  // END GENERATED LEVELS'

const here = path.dirname(fileURLToPath(import.meta.url))
const target = path.join(here, '..', 'levels.ts')
// A Windows checkout with core.autocrlf has this file in CRLF. Work in LF and
// write the file back in the ending it came in, so --check compares content.
const raw = fs.readFileSync(target, 'utf8')
const eol = raw.includes('\r\n') ? '\r\n' : '\n'
const source = raw.replace(/\r\n/g, '\n')
const start = source.indexOf(BEGIN)
const stop = source.indexOf(END)
if (start < 0 || stop < start) throw new Error('levels.ts has lost its generated-level markers')

const body = render(generate())
const next = `${source.slice(0, start + BEGIN.length)}\n${body}\n${source.slice(stop)}`

if (process.argv.includes('--check')) {
  if (next !== source) {
    console.error('\nlevels.ts is not what the generator writes: run it without --check')
    process.exit(1)
  }
  console.log('\nlevels.ts matches the generator')
} else {
  fs.writeFileSync(target, next.replace(/\n/g, eol))
  console.log(`\nwrote ${found_count(body)} levels to ${path.relative(process.cwd(), target)}`)
}

function found_count(text: string): number {
  return (text.match(/name: /g) ?? []).length
}
