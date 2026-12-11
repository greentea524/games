// What each Minigolf course looks like, as data (#197).
//
// Pure — no three.js — so `terrain_test.ts` can hold the colours to rules:
// the ball stands out from every ground it can stop on, the grounds stand
// apart from one another, and the Parkland is the course as it shipped,
// colour for colour. `grass.ts` paints the grounds from these, `scenery.ts`
// builds the landscape round the hole, and `game.ts` takes the ball, the rails
// and the light.
import type { CourseId, Ground } from './holes'

type RGB = readonly [number, number, number]

export interface TurfColours {
  /** The mower's two stripes on a flat green. */
  light: RGB
  dark: RGB
  /** And on a ramp, a shade apart so a slope reads before the ball moves. */
  slopeLight: RGB
  slopeDark: RGB
  /** The cut edge of a slab, top to bottom. */
  side: readonly [string, string, string, string]
  bottom: number
  /** The trimmed ring round the cup. */
  collar: number
  /** Blade strokes: shadow, mid and tip, as rgba. */
  blades: { shadow: string; mid: [string, string]; tip: [string, string] }
}

export interface Terrain {
  name: string
  ball: number
  rail: number
  /** What a rail is made of, for its texture. */
  railKind: 'painted' | 'timber' | 'adobe'
  flag: number
  /** The aim shaft, its strong end, and the direction alone before power (#184). */
  aim: number
  aimStrong: number
  aimPreview: number
  turf: TurfColours
  /** The base colour of each other ground this course lays, as painted. */
  grounds: Partial<Record<Exclude<Ground, 'turf'>, number>>
  /** The sky dome, top to bottom, and the sun's glow. */
  sky: readonly (readonly [number, string])[]
  /** Where the sun is on the sky, its glow and the colour it fades out to, as `r, g, b`. */
  sun: { x: number; y: number; glow: string; fade: string }
  /** Horizon, fog and the stage's clear colour. */
  horizon: number
  /** The key light's colour, and the fill's. */
  keyLight: number
  fillLight: number
  /** The land round the course: apron, meadow, hill and far. */
  land: readonly [number, number, number, number]
  trees: 'park' | 'frosted' | 'desert'
  /** The pond, if there is one: water, or ice. */
  pond: 'water' | 'ice' | null
  /** Drifting clouds overhead, and weather falling through the scene. */
  clouds: number | null
  snowfall: boolean
}

/** The Parkland as it shipped. `terrain_test.ts` pins every value. */
const PARKLAND: Terrain = {
  name: 'Parkland',
  ball: 0xf7f7f2,
  rail: 0xc9d6cd,
  railKind: 'painted',
  flag: 0xe4573d,
  aim: 0xffd166,
  aimStrong: 0xef476f,
  aimPreview: 0xfff4cc,
  turf: {
    light: [68, 168, 98],
    dark: [50, 142, 82],
    slopeLight: [54, 148, 88],
    slopeDark: [40, 124, 73],
    side: ['#2e8850', '#236b3e', '#1d5233', '#163b26'],
    bottom: 0x133320,
    collar: 0x4db56c,
    blades: {
      shadow: 'rgba(18, 66, 36, 0.28)',
      mid: ['rgba(72, 178, 96, 0.24)', 'rgba(48, 146, 80, 0.24)'],
      tip: ['rgba(128, 212, 108, 0.26)', 'rgba(92, 184, 96, 0.20)'],
    },
  },
  grounds: {},
  sky: [
    [0.0, '#448fd0'],
    [0.28, '#6cb4e6'],
    [0.46, '#a9d7eb'],
    [0.53, '#d7ece2'],
    [0.62, '#b9d8c4'],
    [1.0, '#6e9c7c'],
  ],
  sun: { x: 0.68, y: 0.28, glow: '255, 247, 210', fade: '255, 245, 200' },
  horizon: 0xcfe7dc,
  keyLight: 0xfffdf6,
  fillLight: 0xbfe3ff,
  land: [0x2a663f, 0x3f844e, 0x529758, 0x68a671],
  trees: 'park',
  pond: 'water',
  clouds: 0xf7fbf9,
  snowfall: false,
}

/**
 * Winter. The ball is orange, as winter golf balls are: a white one on snow
 * is the one thing on the course that cannot be seen, and `terrain_test.ts`
 * keeps it as the control. The turf is a frosted blue-green, the ice a deep
 * glacier blue so it cannot be mistaken for the snow or the turf, and the
 * rails dark-stained timber: a weathered grey-brown sat on the frosted turf's
 * own lightness and all but vanished against it.
 */
const ALPINE: Terrain = {
  name: 'Alpine',
  ball: 0xff7a1c,
  rail: 0x4b3526,
  railKind: 'timber',
  flag: 0xd9283c,
  aim: 0xffd166,
  aimStrong: 0xef476f,
  aimPreview: 0xffa94d,
  turf: {
    light: [92, 148, 124],
    dark: [74, 128, 108],
    slopeLight: [80, 134, 114],
    slopeDark: [62, 114, 98],
    side: ['#5e8f7d', '#46705f', '#35574a', '#273f36'],
    bottom: 0x22362f,
    collar: 0x78ad96,
    blades: {
      shadow: 'rgba(28, 64, 54, 0.26)',
      mid: ['rgba(150, 196, 178, 0.22)', 'rgba(110, 160, 140, 0.22)'],
      tip: ['rgba(232, 244, 246, 0.30)', 'rgba(214, 232, 236, 0.24)'],
    },
  },
  grounds: { ice: 0x3c86e6, snow: 0xedf2f7 },
  sky: [
    [0.0, '#2f6fae'],
    [0.3, '#5d97cc'],
    [0.47, '#a8c8e2'],
    [0.53, '#e4edf4'],
    [0.62, '#d4e0ea'],
    [1.0, '#b8c8d6'],
  ],
  sun: { x: 0.3, y: 0.34, glow: '255, 250, 240', fade: '255, 250, 240' },
  horizon: 0xdde7ef,
  keyLight: 0xf4f8ff,
  fillLight: 0xc4d8ff,
  land: [0xc9d6e0, 0xdfe7ee, 0xeaf0f5, 0xf4f7fa],
  trees: 'frosted',
  pond: 'ice',
  clouds: 0xf2f6fa,
  snowfall: true,
}

/**
 * Late afternoon in a canyon. The turf is a dry sage green, the sand a warm
 * tan, and the rails terracotta adobe. The sand sits between two limits: paler
 * and the white ball is lost on it, darker and it reads as the turf, and the
 * first olive turf left no tan that cleared both. Darker green, the cup's
 * dark floor stopped standing out on it.
 * The aim is cyan here: the usual yellow shaft was nearly the sand's colour.
 */
const DESERT: Terrain = {
  name: 'Desert',
  ball: 0xf7f7f2,
  rail: 0xb86a45,
  railKind: 'adobe',
  flag: 0x2f7fd0,
  aim: 0x5ee0ff,
  aimStrong: 0xef476f,
  aimPreview: 0xfff4cc,
  turf: {
    light: [110, 150, 70],
    dark: [94, 134, 60],
    slopeLight: [100, 138, 64],
    slopeDark: [84, 122, 54],
    side: ['#8a8a4a', '#6f6c3a', '#5a5230', '#433b24'],
    bottom: 0x3a3120,
    collar: 0x9fb45e,
    blades: {
      shadow: 'rgba(66, 70, 30, 0.26)',
      mid: ['rgba(170, 182, 96, 0.22)', 'rgba(140, 156, 76, 0.22)'],
      tip: ['rgba(214, 206, 128, 0.26)', 'rgba(190, 184, 110, 0.22)'],
    },
  },
  grounds: { sand: 0xdcaa6a },
  sky: [
    [0.0, '#3c4f8c'],
    [0.26, '#8a6fa8'],
    [0.42, '#e08a6a'],
    [0.53, '#f7c48a'],
    [0.62, '#e8b98a'],
    [1.0, '#b47a52'],
  ],
  sun: { x: 0.62, y: 0.47, glow: '255, 214, 150', fade: '255, 214, 150' },
  horizon: 0xf0c99c,
  keyLight: 0xffe6c4,
  fillLight: 0xb8b0e8,
  land: [0xc4975e, 0xd4a86e, 0xddb47c, 0xe6c290],
  trees: 'desert',
  pond: null,
  clouds: 0xf8e0c8,
  snowfall: false,
}

export const TERRAINS: Record<CourseId, Terrain> = {
  parkland: PARKLAND,
  alpine: ALPINE,
  desert: DESERT,
}

/** The cup's dark floor, on every course. */
export const CUP = 0x101a14

/** Every colour a ball can come to rest on, on a course: turf both ways, ramps, and its other grounds. */
export function restingColours(t: Terrain): number[] {
  const rgb = ([r, g, b]: RGB) => (r << 16) | (g << 8) | b
  return [rgb(t.turf.light), rgb(t.turf.dark), rgb(t.turf.slopeLight), rgb(t.turf.slopeDark), ...Object.values(t.grounds)]
}
