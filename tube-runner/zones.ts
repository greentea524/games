// Deck Runner's five places, on the road (#187).
//
// The road runs inside a tunnel, so the tunnel is the whole background: an
// opaque cylinder whose fog closes it thirty units ahead. There is no outside
// to swap. A zone is the tunnel's own skin — the wall, the deck, the kerb, and
// a kind of structure mounted on the wall — and the road's shape never
// changes. `course.ts` keeps every rule in track space, and none of it knows
// this file exists.
//
// ## The rule that does not move
//
// A zone changes hue, never luminance. The road's tone table is fixed: wall
// 0.24, deck 0.30, kerb 0.14, lane markings 0.52, and the hazards at 0.50.
// The markings and the hazards are not in a zone's palette at all. A wall that
// brightened toward the markings would be the same defect the DMG art has
// shipped six times — the thing that can end a run drawn in its background's
// tone. `colourAt` normalises every surface back to its assigned luminance,
// and `zones_test.ts` holds all five places to it.
//
// Every 500 m the tunnel becomes the next place, and after Deep Orbit it loops
// back to the Turbine. At the road's 14 u/s cap that is about 36 seconds per
// place, so a two-minute run meets three of them. The last `ZONE_BLEND` metres
// before a boundary are a crossfade, so the palette arrives instead of
// snapping.

/** Metres (world units) in each zone. One unit is one metre on the HUD. */
export const ZONE_LENGTH = 500

/** How many metres of crossfade lead into a new zone. */
export const ZONE_BLEND = 20

/** The fixed luminance of each surface. Hue may move; these may not. */
export const WALL_LUMA = 0.24
export const DECK_LUMA = 0.3
export const KERB_LUMA = 0.14
/** Scenery is structure: above the deck, below the things that end a run. */
export const PROP_LUMA = 0.36
/** The hazard red the hurdles, barrels, gates and fork walls are drawn in. */
export const HAZARD_LUMA = 0.5
/** The lane dashes' amber. Brighter than the deck and the hazard, on purpose. */
export const MARK_LUMA = 0.52

/** What `scenery.ts` builds for a zone. No kind is a ring or a hoop. */
export type PropKind = 'panels' | 'pipes' | 'vines' | 'grid' | 'stars'

export interface Zone {
  name: string
  /** Wall hue and saturation, at `WALL_LUMA`. */
  wallHue: number
  wallSat: number
  /** Deck hue and saturation, at `DECK_LUMA`. */
  deckHue: number
  deckSat: number
  /** Kerb hue and saturation, at `KERB_LUMA`. */
  kerbHue: number
  kerbSat: number
  /** Wall-mounted scenery hue, at `PROP_LUMA`. */
  propHue: number
  propSat: number
  prop: PropKind
  /** The zone's colour on the HUD's route map. */
  map: string
}

/**
 * The five places, in the order a run meets them.
 *
 * The first is the tunnel exactly as it was before zones existed: the same
 * blue wall and deck the road was drawn in. A run opens on what players know,
 * and the first change has to be earned.
 *
 * The wall hues are kept at least 28 degrees apart so no two places read as
 * the same paint. Ember Works can be orange because the hazard is still a
 * vivid red at its own luminance and the lane dashes keep their amber; a zone
 * never gets the hazard's hue or the marking's.
 */
export const ZONES: readonly Zone[] = [
  {
    name: 'The Turbine',
    wallHue: 0.56,
    wallSat: 0.45,
    deckHue: 0.58,
    deckSat: 0.45,
    kerbHue: 0.56,
    kerbSat: 0.45,
    propHue: 0.55,
    propSat: 0.35,
    prop: 'panels',
    map: '#5b93c4',
  },
  {
    name: 'Ember Works',
    wallHue: 0.03,
    wallSat: 0.42,
    deckHue: 0.05,
    deckSat: 0.18,
    kerbHue: 0.03,
    kerbSat: 0.42,
    propHue: 0.07,
    propSat: 0.45,
    prop: 'pipes',
    map: '#c9774e',
  },
  {
    name: 'Verdant Line',
    wallHue: 0.33,
    wallSat: 0.34,
    deckHue: 0.32,
    deckSat: 0.2,
    kerbHue: 0.33,
    kerbSat: 0.34,
    propHue: 0.28,
    propSat: 0.5,
    prop: 'vines',
    map: '#6ea86a',
  },
  {
    name: 'Neon Grid',
    wallHue: 0.78,
    wallSat: 0.42,
    deckHue: 0.76,
    deckSat: 0.22,
    kerbHue: 0.8,
    kerbSat: 0.42,
    propHue: 0.86,
    propSat: 0.6,
    prop: 'grid',
    map: '#bc7ac8',
  },
  {
    name: 'Deep Orbit',
    wallHue: 0.66,
    wallSat: 0.35,
    deckHue: 0.64,
    deckSat: 0.2,
    kerbHue: 0.66,
    kerbSat: 0.35,
    propHue: 0.6,
    propSat: 0.12,
    prop: 'stars',
    map: '#7f8fc9',
  },
]

export interface Rgb {
  r: number
  g: number
  b: number
}

/** Rec. 601 luma, the same weighting the renderer's checks use. */
export function luma(c: Rgb): number {
  return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b
}

/**
 * HSL to RGB at a fixed lightness, then normalised to `targetLuma`.
 *
 * This is the game's old `surfaceColour` with the hue and saturation exposed:
 * set the colour at the same HSL lightness every time, measure it, and scale
 * it so the luminance is exactly the table's value. Scaling is what makes the
 * ordering real rather than a thing that looked right on one monitor.
 *
 * No clamping. A value above 1 would be clipped by the renderer and the
 * luminance would no longer be the promised one; every colour this file asks
 * for stays inside the gamut (the test checks the outputs).
 */
export function colourAt(hue: number, sat: number, targetLuma: number): Rgb {
  const l = 0.55
  const c = (1 - Math.abs(2 * l - 1)) * sat
  const hp = (((hue % 1) + 1) % 1) * 6
  const x = c * (1 - Math.abs((hp % 2) - 1))
  let r = 0
  let g = 0
  let b = 0
  if (hp < 1) {
    r = c
    g = x
  } else if (hp < 2) {
    r = x
    g = c
  } else if (hp < 3) {
    g = c
    b = x
  } else if (hp < 4) {
    g = x
    b = c
  } else if (hp < 5) {
    r = x
    b = c
  } else {
    r = c
    b = x
  }
  const m = l - c / 2
  const base = { r: r + m, g: g + m, b: b + m }
  const measured = luma(base)
  const scale = targetLuma / Math.max(measured, 1e-4)
  return { r: base.r * scale, g: base.g * scale, b: base.b * scale }
}

export function zoneWall(zone: Zone): Rgb {
  return colourAt(zone.wallHue, zone.wallSat, WALL_LUMA)
}

export function zoneDeck(zone: Zone): Rgb {
  return colourAt(zone.deckHue, zone.deckSat, DECK_LUMA)
}

export function zoneKerb(zone: Zone): Rgb {
  return colourAt(zone.kerbHue, zone.kerbSat, KERB_LUMA)
}

export function zoneProp(zone: Zone): Rgb {
  return colourAt(zone.propHue, zone.propSat, PROP_LUMA)
}

/**
 * The hazard red, fixed for every zone.
 *
 * The same hue and luminance the hurdle, barrel, gate and fork wall have
 * always had. The saturation is a shade under the old 0.82 so the red channel
 * lands inside the gamut instead of being silently clipped by the renderer:
 * a clipped channel would move the luminance the table promised. A zone may
 * repaint the tunnel; nothing may repaint the one surface that can end a run.
 */
export const HAZARD_COLOUR = colourAt(0.02, 0.78, HAZARD_LUMA)

/** The lane dashes' amber, also fixed: the markings are information. */
export const MARK_COLOUR = colourAt(0.09, 0.45, MARK_LUMA)

/** Which zone a distance falls in. Negative distances are the start. */
export function zoneIndexAt(distance: number): number {
  const d = Math.max(0, distance)
  return Math.floor(d / ZONE_LENGTH) % ZONES.length
}

/** The zone at a distance. */
export function zoneAt(distance: number): Zone {
  return ZONES[zoneIndexAt(distance)]
}

/**
 * How far into the crossfade into the *next* zone a distance is: 0..1.
 *
 * The blend occupies the last `ZONE_BLEND` metres before a boundary and ends
 * exactly on it. At the boundary the index has already moved on and this is
 * zero again, so a caller can always blend `zoneIndexAt(d)` toward the next
 * index by this amount.
 */
export function zoneTransitionAt(distance: number): number {
  const into = Math.max(0, distance) % ZONE_LENGTH
  const start = ZONE_LENGTH - ZONE_BLEND
  return into <= start ? 0 : (into - start) / ZONE_BLEND
}
