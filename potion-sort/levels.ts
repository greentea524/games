/**
 * Potion Sort's 15-level wave-paced campaign (#189, #196).
 *
 * Each flask string is written bottom-to-top using the single-letter color
 * legend below, with `''` denoting an empty helper flask. Most levels provide
 * two empty helper flasks; Hard milestone spikes on L6, L9, and L12 tighten
 * to a single empty flask while remaining 100% solver-verified solvable.
 */
import type { Difficulty, Flask, PotionColor } from './puzzle'

const COLOR_LEGEND: Record<string, PotionColor> = {
  R: 'crimson',
  B: 'azure',
  Y: 'amber',
  G: 'emerald',
  V: 'violet',
  O: 'coral',
  T: 'teal',
  P: 'rose',
}

export interface Level {
  readonly name: string
  readonly colors: number
  readonly difficulty: Difficulty
  readonly flasks: readonly Flask[]
}

interface RawLevel {
  readonly name: string
  readonly colors: number
  readonly difficulty: Difficulty
  readonly spec: readonly string[]
}

function parseFlasks(spec: readonly string[]): readonly Flask[] {
  return spec.map((layers) =>
    layers.split('').map((ch) => {
      const color = COLOR_LEGEND[ch]
      if (!color) throw new Error(`Unknown potion color code "${ch}"`)
      return color
    }),
  )
}

const RAW_LEVELS: readonly RawLevel[] = [
  {
    name: 'Primer',
    colors: 3,
    difficulty: 'easy',
    spec: ['RRBY', 'BBYR', 'YYRB', '', ''],
  },
  {
    name: 'Tincture',
    colors: 3,
    difficulty: 'easy',
    spec: ['RYBR', 'BYRY', 'RBYB', '', ''],
  },
  {
    name: 'Decant',
    colors: 4,
    difficulty: 'easy',
    spec: ['RRBG', 'YYBR', 'BBGY', 'GGRY', '', ''],
  },
  {
    name: 'Distill',
    colors: 5,
    difficulty: 'medium',
    spec: ['RBVG', 'BYGR', 'YVRB', 'GVBY', 'VRGY', '', ''],
  },
  {
    name: 'Elixir',
    colors: 5,
    difficulty: 'medium',
    spec: ['VYRG', 'BGYV', 'RBYG', 'GVBR', 'YVRB', '', ''],
  },
  {
    name: 'Infusion',
    colors: 5,
    difficulty: 'hard',
    spec: ['YGBY', 'GVVG', 'YYGR', 'RVRB', 'VBRB', ''],
  },
  {
    name: 'Draught',
    colors: 5,
    difficulty: 'easy',
    spec: ['RRBG', 'YYVR', 'BBGY', 'GGVB', 'VVRY', '', ''],
  },
  {
    name: 'Vial',
    colors: 6,
    difficulty: 'medium',
    spec: ['RBYO', 'GYVR', 'OBVG', 'VORY', 'BGVO', 'RYGB', '', ''],
  },
  {
    name: 'Alembic',
    colors: 6,
    difficulty: 'hard',
    spec: ['VVBG', 'GYYO', 'RYRY', 'OGBV', 'OBGB', 'RORV', ''],
  },
  {
    name: 'Crucible',
    colors: 6,
    difficulty: 'easy',
    spec: ['RRBB', 'YYGG', 'VVOO', 'BBRY', 'GGVY', 'OORV', '', ''],
  },
  {
    name: 'Tonic',
    colors: 6,
    difficulty: 'medium',
    spec: ['OBGY', 'VRBO', 'YGVR', 'ROYB', 'GVOR', 'BYVG', '', ''],
  },
  {
    name: 'Catalyst',
    colors: 7,
    difficulty: 'hard',
    spec: ['TROB', 'YRYB', 'OVBY', 'OGRY', 'RTGT', 'GGTO', 'VBVV', ''],
  },
  {
    name: 'Solvent',
    colors: 7,
    difficulty: 'medium',
    spec: ['GYRB', 'VBYG', 'OGVY', 'TVOG', 'RTOV', 'BRTO', 'YBRT', '', ''],
  },
  {
    name: 'Alkahest',
    colors: 8,
    difficulty: 'medium',
    spec: ['RRBT', 'YYGP', 'BBVR', 'GGTO', 'VVRY', 'OOBG', 'TTPO', 'PPVY', '', ''],
  },
  {
    name: 'Philosopher',
    colors: 8,
    difficulty: 'hard',
    spec: ['OPTP', 'RVYG', 'YGPV', 'ORYG', 'BTRV', 'OTPB', 'OBGY', 'RBVT', '', ''],
  },
]

export const LEVELS: readonly Level[] = RAW_LEVELS.map((raw) => ({
  name: raw.name,
  colors: raw.colors,
  difficulty: raw.difficulty,
  flasks: parseFlasks(raw.spec),
}))

/**
 * Deterministic version fingerprint of the shipped campaign so saved progress
 * ignores stale records if levels are ever reordered or edited (#141, #151).
 */
export const LEVELS_KEY = RAW_LEVELS.map(
  (level) => `${level.name}:${level.difficulty}:${level.spec.join('/')}`,
).join('|')
