// The ground as one ground (#216): soil in layers, granite as stones in it,
// bedrock as an old buried slab, and turf over the top with its cut edge at a
// hole's rim.
//
// The plot is faces, in one mesh and one draw call (#210, #217), and the
// lawn round it is a few boxes. Both are drawn by the shader here, which
// colours a point by where it is in the world and not by which cube it is
// on. So no seam is drawn round a cube, and a layer runs on from one cube to
// the next, round a pit's corner and into the lawn's own soil.
//
// One texture does all the patterns, a different one in each channel. It is
// made of numbers and not on a canvas, whose alpha would spoil the others.
import * as THREE from 'three'
import { mulberry32 } from './generate'
import { ROCK, SOIL_LAYERS, YARD_COLOURS } from './palette'
import { BEDROCK, GRANITE } from './hunt'

/** The pattern's size, and how many cubes it covers before it repeats. */
const SIZE = 256
const COVERS = 4

/** Smooth noise that joins at its edges, `cells` lumps across, averaging a half. */
function lumps(rand: () => number, cells: number): (x: number, y: number) => number {
  const at = Float32Array.from({ length: cells * cells }, () => rand())
  const ease = (t: number) => t * t * (3 - 2 * t)
  return (x, y) => {
    const u = (x / SIZE) * cells
    const v = (y / SIZE) * cells
    const i = Math.floor(u)
    const j = Math.floor(v)
    const fu = ease(u - i)
    const fv = ease(v - j)
    const p = (a: number, b: number) => at[(((b % cells) + cells) % cells) * cells + (((a % cells) + cells) % cells)]
    return (p(i, j) * (1 - fu) + p(i + 1, j) * fu) * (1 - fv) + (p(i, j + 1) * (1 - fu) + p(i + 1, j + 1) * fu) * fv
  }
}

/** The four patterns: crumbs, pebbles, broad lumps, and blades of grass. */
export function groundPattern(): Uint8Array {
  const rand = mulberry32(216)
  const data = new Uint8Array(SIZE * SIZE * 4)
  const fine = lumps(rand, 128)
  const mid = lumps(rand, 48)
  const broad = lumps(rand, 6)
  const broader = lumps(rand, 14)
  const pebbles = new Float32Array(SIZE * SIZE)
  for (let i = 0; i < 150; i++) {
    const cx = rand() * SIZE
    const cy = rand() * SIZE
    const rx = 1.5 + rand() * 3.2
    const ry = rx * (0.6 + rand() * 0.4)
    for (let y = Math.floor(cy - ry); y <= cy + ry; y++) {
      for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
        const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2
        if (d >= 1) continue
        // Lit from above: paler at the top of a pebble than at its foot.
        const k = (((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE)
        pebbles[k] = 0.55 + 0.45 * ((y - cy) / ry)
      }
    }
  }
  const grass = new Float32Array(SIZE * SIZE).fill(0.5)
  for (let i = 0; i < 2600; i++) {
    const shade = 0.22 + rand() * 0.66
    let x = rand() * SIZE
    const y0 = rand() * SIZE
    const lean = (rand() - 0.5) * 0.7
    const len = 4 + rand() * 7
    for (let t = 0; t < len; t++) {
      const k = (Math.floor(y0 + t) % SIZE) * SIZE + (((Math.floor(x) % SIZE) + SIZE) % SIZE)
      grass[k] = shade
      x += lean
    }
  }
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const k = y * SIZE + x
      data[k * 4] = 255 * (0.6 * fine(x, y) + 0.4 * mid(x, y))
      data[k * 4 + 1] = 255 * Math.max(0, pebbles[k])
      data[k * 4 + 2] = 255 * (0.65 * broad(x, y) + 0.35 * broader(x, y))
      data[k * 4 + 3] = 255 * grass[k]
    }
  }
  return data
}

function groundTexture(): THREE.DataTexture {
  const texture = new THREE.DataTexture(groundPattern(), SIZE, SIZE, THREE.RGBAFormat)
  // Patterns, not colours: read as the numbers they are.
  texture.colorSpace = THREE.NoColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.magFilter = THREE.LinearFilter
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

const vec = (colour: number): string => {
  const c = new THREE.Color(colour)
  return `vec3(${c.r.toFixed(5)}, ${c.g.toFixed(5)}, ${c.b.toFixed(5)})`
}
const num = (v: number): string => v.toFixed(4)

export interface GroundOptions {
  /** A cube's size in the world. */
  cube: number
  /** The lawn's top, in the world. */
  top: number
  /** Half the plot's width, in cubes: its own turf is inside that. */
  half: number
  /** For the plot's own mesh (`plotmesh.ts`), whose points say what they are of. The lawn round it is plain soil and turf. */
  faces?: boolean
}

let texture: THREE.DataTexture | null = null

/**
 * The ground's material. With `faces` it reads `rockLook` at each point: the
 * kind of rock, how strongly the point's colour is mixed in (a hole's tint),
 * 1 for cracked granite, and 1 for a section, which is drawn as soil
 * whatever the kind. Without, it is plain soil.
 */
export function groundMaterial({ cube, top, half, faces = false }: GroundOptions): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: faces })
  // three reads it on any material; its types have it on some.
  if (faces) (material as THREE.Material & { defines?: Record<string, string> }).defines = { SOIL_FACES: '' }
  const pattern = { value: (texture ??= groundTexture()) }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.pattern = pattern
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vCell;
varying vec3 vOut;
varying vec4 vLook;
#ifdef SOIL_FACES
attribute vec2 rockLook;
attribute vec3 home;
#endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vec4 groundAt = vec4(transformed, 1.0);
vec3 groundOut = normal;
vLook = vec4(0.0);
#ifdef SOIL_FACES
// Coloured by where the point was on its cube, wherever it is drawn (#217).
groundAt = vec4(home, 1.0);
// Its side, whether it is a section, whether it is cracked and what it is,
// in one number: plotmesh.ts packs it.
float code = rockLook.x;
float side = floor(code / 16.0);
code -= side * 16.0;
float section = floor(code / 8.0);
code -= section * 8.0;
float crackedHere = floor(code / 4.0);
vLook = vec4(code - crackedHere * 4.0, rockLook.y, crackedHere, section);
float axis = floor(side / 2.0);
float away = 1.0 - 2.0 * mod(side, 2.0);
groundOut = away * vec3(axis < 0.5 ? 1.0 : 0.0, axis > 0.5 && axis < 1.5 ? 1.0 : 0.0, axis > 1.5 ? 1.0 : 0.0);
#endif
vCell = (modelMatrix * groundAt).xyz / ${num(cube)};
vOut = groundOut;`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D pattern;
varying vec3 vCell;
varying vec3 vOut;
varying vec4 vLook;
const float TOP = ${num(top / cube)};

vec3 soilHere(vec4 near, vec2 uv, float depth) {
  // The layers' edges wander with where they are over the ground, so an edge
  // meets itself round a corner.
  float wander = texture2D(pattern, vCell.xz / ${num(COVERS * 2.6)}).b - 0.5;
  float sub = smoothstep(-0.13, 0.13, depth - ${num(SOIL_LAYERS[1].from)} - wander * 1.1);
  float clay = smoothstep(-0.2, 0.2, depth - ${num(SOIL_LAYERS[2].from)} + wander * 1.5);
  float crumb = near.r - 0.5;
  vec3 a = ${vec(SOIL_LAYERS[0].colour)} * (1.0 + crumb * 1.0 + near.g * 0.22);
  vec3 b = ${vec(SOIL_LAYERS[1].colour)} * (1.0 + crumb * 0.5 + near.g * 0.5);
  // Clay is smooth, and lies in bands.
  float band = texture2D(pattern, vec2(uv.x * 0.18, uv.y * 1.1)).b - 0.5;
  vec3 c = ${vec(SOIL_LAYERS[2].colour)} * (1.0 + band * 0.55 + crumb * 0.16);
  return mix(mix(a, b, sub), c, clay) * (0.9 + near.b * 0.2);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `{
  vec3 facing = abs(vOut);
  bool level = facing.y > 0.5;
  vec2 at = level ? vCell.xz : facing.x > 0.5 ? vCell.zy : vCell.xy;
  vec2 uv = at / ${num(COVERS)};
  vec4 near = texture2D(pattern, uv);
  float depth = TOP - vCell.y;
  bool lawn = level && vOut.y > 0.0 && depth < 0.02;
  // The soil's layers are worked out only where soil shows: grass is most of
  // the screen, and a slab is all slab.
  vec3 ground = vec3(0.0);
  float kind = vLook.w > 0.5 ? 0.0 : vLook.x;
  bool slab = kind > ${num(BEDROCK - 0.5)};
  if (!lawn && !slab) ground = soilHere(near, uv, depth);
  if (lawn) {
    vec3 turf = max(abs(vCell.x), abs(vCell.z)) < ${num(half)} ? ${vec(YARD_COLOURS.plot)} : ${vec(YARD_COLOURS.lawn)};
    ground = turf * (1.0 + (near.a - 0.5) * 0.75) * (0.86 + near.b * 0.28);
  } else if (!level) {
    // The turf's cut edge: roots, then a line of shade under them.
    float edge = 0.13 + (near.r - 0.5) * 0.12;
    ground = mix(ground, ground * 0.7, smoothstep(edge + 0.12, edge, depth));
    ground = mix(ground, ${vec(YARD_COLOURS.turfEdge)} * (0.8 + near.a * 0.4), smoothstep(edge + 0.02, edge - 0.02, depth));
  }
  if (kind > ${num(GRANITE - 0.5)} && !slab) {
    // A stone nearly as big as its cube, set in the soil: rounder than the
    // cube, its edge uneven, and no two of quite the same grey.
    vec2 cell = floor(at + 0.5);
    vec2 q = at - cell;
    float own = fract(sin(dot(cell + facing.xy * 7.0, vec2(12.9898, 78.233))) * 43758.5453);
    vec2 r = abs(q) - vec2(0.27 + own * 0.03, 0.29 - own * 0.04);
    float out1 = length(max(r, 0.0)) + min(max(r.x, r.y), 0.0) - 0.19 + (near.b - 0.5) * 0.14;
    float fleck = smoothstep(0.6, 0.72, near.r) * 0.24 - smoothstep(0.4, 0.28, near.r) * 0.32;
    vec3 stone = ${vec(ROCK[GRANITE])} * (0.93 + own * 0.14 + fleck);
    // Rounded: lit toward its top left, dark at its foot.
    stone *= 1.0 + dot(q, vec2(-0.12, level ? -0.12 : 0.22)) + smoothstep(-0.1, 0.0, out1) * -0.28;
    if (vLook.z > 0.5) {
      // Cracked by one scoop: darker, with the crack across it.
      float crack = abs(q.x * 0.55 + q.y * 0.8 + (near.b - 0.5) * 0.5 + sin(q.x * 17.0 + own * 6.0) * 0.045);
      stone *= 0.68 * (0.25 + 0.75 * smoothstep(0.012, 0.045, crack));
    }
    float inside = smoothstep(0.015, -0.015, out1);
    ground = mix(ground * (0.55 + 0.45 * smoothstep(0.0, 0.12, out1)), stone, inside);
  } else if (slab) {
    // An old slab: courses along it, chipped, with nothing between one cube
    // of it and the next.
    float course = level ? 0.0 : smoothstep(0.06, 0.02, abs(fract(vCell.y * 2.0 + (near.b - 0.5) * 0.35) - 0.5));
    float chip = smoothstep(0.66, 0.78, near.r) * 0.3;
    float worn = texture2D(pattern, vec2(uv.x * 0.5, uv.y * 3.0)).b - 0.5;
    ground = ${vec(ROCK[BEDROCK])} * (0.95 + worn * 0.9 + chip + course * 0.9);
  }
  #ifdef USE_COLOR
  // A hole in its reading's colour. The turf's edge keeps its own.
  float tinted = !level && kind < 0.5 ? smoothstep(0.16, 0.24, depth) : 1.0;
  ground = mix(ground, vColor.rgb * (0.86 + near.r * 0.28), vLook.y * tinted);
  #endif
  diffuseColor.rgb = ground;
}`,
      )
  }
  material.customProgramCacheKey = () => 'voxel-digger-ground'
  return material
}
