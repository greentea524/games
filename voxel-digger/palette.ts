// Deep Signal's colours, as rules (#203).
//
// Three rock kinds, four reading bands and three caches, and every one of
// them has to read against every rock it can be seen on. `palette_test.ts`
// holds them to that, the way `minigolf/terrain.ts` holds Minigolf's grounds:
// a colour that fails a rule is changed, not the rule. Pure, so the test can
// import it under tsx.
import { BEDROCK, GRANITE, SOIL, type CacheKind, type Rock } from './hunt'

export const BACKGROUND = 0x0d1016

/**
 * Each kind of rock. The cubes are tinted per instance a few per cent either
 * way (`game.ts`), and drawn through a texture that differs by kind, so the
 * colour is not the only thing telling them apart.
 *
 * Soil is the topsoil of `SOIL_LAYERS`, which every rule holds beside it.
 * Granite is a cool grey because a pink one sat near the warm reading's
 * amber. Bedrock is nearly the background: it is the rock nothing goes
 * through. It went a shade darker for the soil's layers (#216), to leave
 * room for a dark topsoil between it and the subsoil.
 */
export const ROCK: Record<Rock, number> = {
  [SOIL]: 0x5b3b25,
  [GRANITE]: 0x8f9196,
  [BEDROCK]: 0x1c222e,
}

/**
 * The soil's three layers, from the top (#216): a dark topsoil, an ochre
 * subsoil and a grey clay. There is little room for them. A lighter brown
 * sits near the hot reading's red and a darker one near bedrock, so they
 * differ in hue as much as in brightness, and `soil.ts` gives each its own
 * grain. A red clay was as clear of the red reading's marker, and was
 * dropped because a hole tinted hot sat in soil already half way to it.
 */
export const SOIL_LAYERS: readonly { name: string; colour: number; from: number }[] = [
  { name: 'topsoil', colour: 0x5b3b25, from: 0 },
  { name: 'subsoil', colour: 0x6e552c, from: 1.5 },
  { name: 'clay', colour: 0x6a5a4c, from: 4 },
]

/** The soil's colour `depth` cubes under the lawn's top. The drawn edge between two layers wanders a little either side. */
export const soilAt = (depth: number): number => [...SOIL_LAYERS].reverse().find((l) => depth >= l.from)?.colour ?? SOIL_LAYERS[0].colour

export type Band = 'hot' | 'warm' | 'cool' | 'none'

/** The band a reading falls in: 1–2 hot, 3–4 warm, 5–6 cool, nothing in range none. */
export function bandOf(value: number | null): Band {
  if (value === null) return 'none'
  if (value <= 2) return 'hot'
  if (value <= 4) return 'warm'
  return 'cool'
}

/**
 * What a reading's marker says. Always something, so a reading never rests on
 * its colour alone: a number, or a dash for nothing in range.
 */
export const readingLabel = (value: number | null): string => (value === null ? '—' : String(value))

/** A colour as CSS. */
export const css = (colour: number): string => `#${colour.toString(16).padStart(6, '0')}`

/** A reading's marker, and the ink its number is drawn in on it. */
export const READING: Record<Band, { fill: number; ink: number }> = {
  hot: { fill: 0xd42a36, ink: 0xffffff },
  warm: { fill: 0xf7a21b, ink: 0x1a1204 },
  cool: { fill: 0x2f7bff, ink: 0x06101f },
  none: { fill: 0xeef1f5, ink: 0x1b2028 },
}

/**
 * A dug hole in its reading's colour (#215). The soil and granite round a
 * cube dug out are tinted toward its band's colour, so a reading stays on the
 * plot after its number has gone. A hole with nothing in range stays plain,
 * since a hole tinted for the least useful reading was the loudest thing on
 * the lawn, and bedrock stays plain, since the sky blue over it came out the
 * chest's lacquer.
 *
 * They are the reading's hues, set further apart than the markers', and mixed
 * in strongly: at less, the amber on granite came out the gold of a found
 * cache's glow. `palette_test.ts` holds a hole's colour to its rock, to the
 * other bands' and to every cache and glow.
 */
export const HOLE: { share: number; tint: Record<Exclude<Band, 'none'>, number> } = {
  share: 0.8,
  tint: { hot: 0xc91d1d, warm: 0xff7733, cool: 0x33ccff },
}

/** Each cache's main colour and its trim. */
export const CACHE: Record<CacheKind, { body: number; trim: number }> = {
  // A velvet pouch with a gold coin at its mouth.
  coin: { body: 0x7b46c8, trim: 0xf5c542 },
  // Lacquered blue, banded in brass. A wooden chest was the first choice,
  // and a wooden chest in brown soil is a chest you cannot see; a red one
  // was the second, and sat as near the soil.
  chest: { body: 0x2f62e0, trim: 0xe9b949 },
  gem: { body: 0x2fe6b9, trim: 0xa9fff0 },
}

/**
 * The glow of a cache through the rock in front of it, and how opaque it is
 * drawn. A found cache glows gold; one revealed at the end of a round
 * because it was missed glows magenta, so the two can be told apart. A cold
 * blue was the first choice for a miss, and on the grey granite it barely
 * showed at all.
 */
export const GLOW = { found: 0xffe066, missed: 0xff5ad2, opacity: 0.6 }

/**
 * The yard round the plot (#215, #216): the lawn the plot is sunk in, the
 * plot's own turf, a little paler, and the turf's cut edge at a hole's rim.
 * The turf is told from the soil and granite a spade goes through by as
 * much as those are told from each other, and its edge from the topsoil,
 * the one soil it meets.
 */
export const YARD_COLOURS = { lawn: 0x4f8a32, plot: 0x5b9238, turfEdge: 0x44702b }

/** What stands in the yard, and what is past it (#216). None of it is dug, or read by. */
export const PROPS = {
  sky: 0x9cc3d9,
  field: 0x47762f,
  hedge: 0x3f6b31,
  fence: 0xcbb994,
  post: 0xb39f79,
  shed: 0x6d8475,
  shedTrim: 0xd9d2bd,
  roof: 0x4b5058,
  door: 0x566a5e,
  trunk: 0x6a4d35,
  leaf: 0x3f7431,
  leafLight: 0x55893b,
  string: 0xf2ead2,
}

/** A garden stake's wood (#216): a pale ash, clear of every soil, the turf and the stones it stands in. */
export const STAKE = 0xead9ae

/**
 * The digger (#215): lilac overalls, a straw hat, a pale shirt, dark boots,
 * and a spade with an ash handle and a steel blade. The overalls are most of
 * what is seen of it, and are held clear of every rock, the lawn, every
 * cache, every reading and both glows. #212's miner wore green, which was
 * clear of the cavern and is lost on a lawn; blue sat on the chest, orange
 * on the warm reading and red on the hot one.
 */
export const DIGGER = {
  overalls: 0xe8b0f8,
  /** Pockets, patches and the waistband: the overalls' own lilac, in shade. */
  seam: 0xc48bd9,
  shirt: 0xeef1f5,
  skin: 0xe2b48c,
  hat: 0xe3c77a,
  band: 0x9a4630,
  boots: 0x2b3440,
  sole: 0x59636f,
  hair: 0x3d271a,
  gloves: 0xb8713a,
  brass: 0xe0b04a,
  handle: 0x9a6a3a,
  blade: 0xb8c0c8,
}
