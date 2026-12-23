// The digger: a jointed gardener, and the spade it carries.
//
// #215's was capsules: a leg was one straight piece from the hip to the boot
// and an arm one from the shoulder to the hand, thin, with nothing on the
// back that a player looks at. It read as a stick figure. This one has knees,
// elbows and ankles, a waist and a neck, and clothes: dungarees with their
// straps crossed behind, a shirt with its sleeves rolled, gloves, wellingtons,
// a neckerchief, and hair tied under the straw hat.
//
// The camera is behind, so the back is this character's face: the straps, the
// seat's pockets, the hair and the hat are what is seen, and are drawn larger
// than life for it.
//
// Every piece hangs straight down its own −y from its joint. `pose.ts` puts
// the joints where they go. No DOM here, so the tests build it under tsx.
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { DIGGER } from './palette'
import { HALF_WIDTH, STAND_HEIGHT } from './walk'

/** The digger's box, in cubes: across, high, and deep. */
export const DIGGER_BOX: readonly [number, number, number] = [HALF_WIDTH * 2, STAND_HEIGHT, HALF_WIDTH * 2]

// ------------------------------------------------------------- the skeleton
//
// In cubes, feet at the origin, facing −z.

/** The ankle's height over the ground. */
export const ANKLE = 0.1
export const SHIN = 0.295
export const THIGH = 0.315
/** The hips' height with both legs straight. */
export const STAND = ANKLE + SHIN + THIGH
/** The waist over the hips, and the neck and the shoulders over the waist. */
export const WAIST = 0.08
export const NECK = 0.46
export const SHOULDER = { x: 0.185, y: 0.36 }
export const UPPER_ARM = 0.245
/** From the elbow to the middle of the hand. */
export const FOREARM = 0.25
export const HIP_X = 0.09
/** The head is drawn this much larger than its numbers. */
const HEAD = 1.06

/** The spade's length, from the middle of its grip to the tip of its blade. */
export const SPADE_LENGTH = 1.1

// ----------------------------------------------------------------- the parts

/** One cross-section: its height, half-width, half-depth, and its middle. */
type Ring = readonly [y: number, w: number, d: number, z?: number, x?: number]
type Colour = keyof typeof DIGGER

function paint(geometry: THREE.BufferGeometry, colour: Colour): THREE.BufferGeometry {
  const c = new THREE.Color(DIGGER[colour])
  const n = geometry.getAttribute('position').count
  const colours = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) c.toArray(colours, i * 3)
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3))
  geometry.deleteAttribute('uv')
  return geometry
}

/** A closed skin over a stack of cross-sections, lowest first. `square` 2 is round, 4 a box with soft corners. */
function loft(rings: readonly Ring[], colour: Colour, square = 2, sides = 16): THREE.BufferGeometry {
  const positions: number[] = []
  const index: number[] = []
  const bulge = (n: number) => Math.sign(n) * Math.abs(n) ** (2 / square)
  for (const [y, w, d, z = 0, x = 0] of rings)
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2
      positions.push(x + w * bulge(Math.cos(a)), y, z + d * bulge(Math.sin(a)))
    }
  for (let ring = 0; ring < rings.length - 1; ring++)
    for (let i = 0; i < sides; i++) {
      const a = ring * sides + i
      const b = ring * sides + ((i + 1) % sides)
      index.push(a, a + sides, b, b, a + sides, b + sides)
    }
  for (const [ring, up] of [[0, false], [rings.length - 1, true]] as const) {
    const [y, , , z = 0, x = 0] = rings[ring]
    const middle = positions.length / 3
    positions.push(x, y, z)
    for (let i = 0; i < sides; i++) {
      const a = ring * sides + i
      const b = ring * sides + ((i + 1) % sides)
      index.push(middle, up ? b : a, up ? a : b)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return paint(geometry, colour)
}

/** A soft-cornered box, by its middle and its half-sizes. */
function box(at: readonly [number, number, number], [w, h, d]: readonly [number, number, number], colour: Colour) {
  const [x, y, z] = at
  return loft([[y - h, w * 0.88, d * 0.88, z, x], [y - h * 0.7, w, d, z, x], [y + h * 0.7, w, d, z, x], [y + h, w * 0.88, d * 0.88, z, x]], colour, 4, 12)
}

const ball = (at: readonly [number, number, number], [w, h, d]: readonly [number, number, number], colour: Colour) =>
  paint(new THREE.SphereGeometry(1, 12, 8).scale(w, h, d).translate(...at), colour)

/** A band laid along a line of points: a strap. */
const strap = (points: readonly (readonly [number, number, number])[], colour: Colour, radius = 0.017) =>
  paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 18, radius, 6, false), colour)

/** Turns a shape modelled standing up to lie along the ground, its top to the front. */
const forward = (geometry: THREE.BufferGeometry) => geometry.rotateX(-Math.PI / 2)

const SIDES = [-1, 1] as const

const pelvisParts = () => [
  loft([[-0.09, 0.09, 0.085], [-0.06, 0.145, 0.118], [0, 0.162, 0.128], [0.06, 0.155, 0.12], [0.1, 0.148, 0.114]], 'overalls', 2.4),
  // The seat's two pockets, each with its hem.
  ...SIDES.flatMap((s) => [
    box([s * 0.07, -0.005, 0.122], [0.046, 0.042, 0.012], 'seam'),
    box([s * 0.07, 0.036, 0.125], [0.05, 0.009, 0.013], 'overalls'),
  ]),
]

const chestParts = () => [
  // The shirt, full at the chest and round at the shoulders.
  loft(
    [
      [0, 0.142, 0.11],
      [0.12, 0.158, 0.12],
      [0.24, 0.176, 0.122],
      [0.33, 0.182, 0.112],
      [0.39, 0.158, 0.095],
      [0.43, 0.105, 0.075],
      [0.45, 0.06, 0.055],
    ],
    'shirt',
    2.4,
  ),
  // The dungarees over it, up to the shoulder blades.
  loft([[-0.03, 0.15, 0.117], [0.02, 0.153, 0.121], [0.12, 0.17, 0.131], [0.2, 0.18, 0.134], [0.235, 0.168, 0.133], [0.245, 0.15, 0.12]], 'overalls', 2.6),
  // Their waistband.
  loft([[-0.012, 0.15, 0.118], [-0.004, 0.158, 0.126], [0.022, 0.16, 0.128], [0.03, 0.15, 0.118]], 'seam', 2.5),
  // The bib's pocket, and the straps: crossed behind, buttoned in front.
  box([0, 0.14, -0.133], [0.06, 0.045, 0.01], 'seam'),
  ...SIDES.flatMap((s) => [
    strap([[-s * 0.095, 0.2, 0.125], [-s * 0.03, 0.29, 0.128], [s * 0.05, 0.37, 0.108], [s * 0.1, 0.425, 0.045], [s * 0.105, 0.42, -0.035], [s * 0.09, 0.34, -0.108], [s * 0.08, 0.22, -0.134]], 'overalls', 0.021),
    ball([s * 0.08, 0.225, -0.15], [0.018, 0.018, 0.012], 'brass'),
    ball([-s * 0.092, 0.205, 0.142], [0.017, 0.017, 0.011], 'brass'),
  ]),
  // A neckerchief, its corner down the back.
  loft([[0.405, 0.075, 0.07], [0.42, 0.096, 0.09], [0.445, 0.09, 0.084], [0.465, 0.066, 0.062]], 'band'),
  loft([[0.33, 0.008, 0.006, 0.122], [0.38, 0.045, 0.012, 0.108], [0.43, 0.07, 0.016, 0.075]], 'band'),
]

const headParts = () => [
  loft([[-0.05, 0.05, 0.05], [0.05, 0.048, 0.048]], 'skin'),
  // The jaw, the cheeks and the crown.
  loft([[0.0, 0.05, 0.055, -0.02], [0.03, 0.095, 0.1, -0.012], [0.09, 0.124, 0.126], [0.16, 0.128, 0.13], [0.22, 0.11, 0.112], [0.26, 0.06, 0.062]], 'skin', 2.2),
  // The hair, down to the nape and round the ears, the face left out of it.
  loft([[0.005, 0.06, 0.03, 0.075], [0.035, 0.108, 0.062, 0.06], [0.1, 0.135, 0.1, 0.038], [0.17, 0.139, 0.125, 0.016], [0.21, 0.13, 0.125, 0.01]], 'hair', 2.2),
  // Tied low, in a tail over the neckerchief.
  loft([[-0.1, 0.008, 0.008, 0.165], [-0.07, 0.034, 0.028, 0.168], [-0.01, 0.048, 0.04, 0.16], [0.04, 0.036, 0.034, 0.145], [0.06, 0.022, 0.022, 0.135]], 'hair'),
  loft([[0.034, 0.03, 0.03, 0.148], [0.042, 0.04, 0.04, 0.147], [0.058, 0.04, 0.04, 0.142], [0.066, 0.028, 0.028, 0.14]], 'overalls'),
  ...SIDES.flatMap((s) => [
    ball([s * 0.046, 0.115, -0.122], [0.015, 0.021, 0.01], 'boots'),
    ball([s * 0.128, 0.1, -0.012], [0.018, 0.03, 0.022], 'skin'),
  ]),
  ball([0, 0.085, -0.13], [0.018, 0.016, 0.018], 'skin'),
  // The straw hat: a wide brim that dips at its edge, a band, a pinched crown.
  loft([[0.158, 0.262, 0.262], [0.164, 0.27, 0.27], [0.182, 0.235, 0.235], [0.196, 0.15, 0.15], [0.2, 0.1, 0.1]], 'hat', 2, 24),
  loft([[0.19, 0.144, 0.144], [0.2, 0.152, 0.152], [0.232, 0.149, 0.149], [0.24, 0.138, 0.138]], 'band', 2, 24),
  loft([[0.2, 0.146, 0.146], [0.25, 0.142, 0.142], [0.31, 0.126, 0.13], [0.336, 0.098, 0.106], [0.342, 0.05, 0.06]], 'hat', 2, 24),
]

const thighParts = () => [
  loft([[-0.355, 0.058, 0.06], [-0.315, 0.074, 0.078], [-0.14, 0.083, 0.09], [-0.03, 0.086, 0.098], [0.04, 0.062, 0.07]], 'overalls', 2.2),
]

const shinParts = (side: number) => [
  loft([[-0.19, 0.066, 0.068], [-0.1, 0.074, 0.078], [-0.02, 0.074, 0.079], [0.045, 0.056, 0.06]], 'overalls', 2.2),
  // A patch on the knee.
  box([side * 0.004, -0.012, -0.075], [0.042, 0.045, 0.01], 'seam'),
  // The wellington's leg, wider than the shin, with a rim.
  loft([[-0.315, 0.055, 0.058], [-0.24, 0.066, 0.07], [-0.145, 0.08, 0.084], [-0.13, 0.08, 0.084], [-0.125, 0.068, 0.072]], 'boots'),
  loft([[-0.157, 0.079, 0.083], [-0.153, 0.087, 0.091], [-0.133, 0.088, 0.092], [-0.127, 0.08, 0.084]], 'sole'),
]

const bootParts = () => [
  // The sole, and the boot on it, heel to toe.
  forward(loft([[-0.078, 0.045, 0.013, -0.086], [-0.062, 0.06, 0.014, -0.086], [0.05, 0.062, 0.014, -0.086], [0.12, 0.062, 0.014, -0.086], [0.156, 0.036, 0.012, -0.086]], 'sole', 3)),
  forward(loft([[-0.072, 0.044, 0.04, -0.03], [-0.052, 0.06, 0.066, -0.012], [0.01, 0.062, 0.066, -0.014], [0.06, 0.06, 0.042, -0.038], [0.115, 0.058, 0.034, -0.046], [0.148, 0.03, 0.018, -0.058]], 'boots', 2.3)),
]

const upperArmParts = () => [
  loft([[-0.265, 0.04, 0.04], [-0.22, 0.056, 0.056], [-0.1, 0.06, 0.061], [0, 0.066, 0.067], [0.04, 0.05, 0.05], [0.055, 0.022, 0.022]], 'shirt'),
]

const forearmParts = () => [
  // The sleeve rolled at the elbow, the forearm, and a glove with its cuff.
  loft([[-0.05, 0.052, 0.052], [-0.04, 0.062, 0.062], [0.0, 0.062, 0.062], [0.035, 0.042, 0.042]], 'shirt'),
  loft([[-0.19, 0.034, 0.036], [-0.1, 0.042, 0.044], [-0.03, 0.046, 0.046]], 'skin'),
  loft([[-0.21, 0.036, 0.038], [-0.2, 0.046, 0.048], [-0.158, 0.05, 0.052], [-0.15, 0.042, 0.044]], 'gloves'),
]

const handParts = () => [
  ball([0, 0, 0], [0.052, 0.056, 0.054], 'gloves'),
  ball([0.022, 0.01, -0.042], [0.02, 0.028, 0.022], 'gloves'),
]

/** A blade: a sheet of steel with its foot rounded, dished a little by its edges, its top at the origin. */
function bladeGeometry(): THREE.BufferGeometry {
  const [w, h, r] = [0.1, 0.27, 0.075]
  const shape = new THREE.Shape()
  shape.moveTo(-w, 0)
  shape.lineTo(w, 0)
  shape.lineTo(w, -h + r)
  shape.quadraticCurveTo(w * 0.8, -h + 0.01, 0, -h)
  shape.quadraticCurveTo(-w * 0.8, -h + 0.01, -w, -h + r)
  shape.closePath()
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.022, bevelEnabled: false, curveSegments: 6 })
  geometry.translate(0, 0, -0.011)
  // Extruded shapes carry no index, and everything else here does.
  geometry.setIndex(Array.from({ length: geometry.getAttribute('position').count }, (_, i) => i))
  return geometry
}

/** The spade down its own −y from the middle of its grip: a D-handle, an ash shaft, a steel socket and a blade. */
const spadeParts = () => [
  paint(new THREE.TorusGeometry(0.044, 0.014, 6, 14), 'handle'),
  loft([[-0.8, 0.02, 0.02], [-0.06, 0.02, 0.02], [-0.04, 0.026, 0.02]], 'handle'),
  loft([[-0.86, 0.03, 0.02], [-0.8, 0.03, 0.026], [-0.72, 0.026, 0.026], [-0.71, 0.021, 0.021]], 'blade'),
  paint(bladeGeometry(), 'blade').translate(0, -SPADE_LENGTH + 0.27, 0),
]

/** The names `pose.ts` moves the pieces by. A pair's 0 is the left. */
export const PIECES = {
  pelvis: pelvisParts,
  chest: chestParts,
  head: headParts,
  'thigh-0': thighParts,
  'thigh-1': thighParts,
  'shin-0': () => shinParts(-1),
  'shin-1': () => shinParts(1),
  'boot-0': bootParts,
  'boot-1': bootParts,
  'upper-0': upperArmParts,
  'upper-1': upperArmParts,
  'fore-0': forearmParts,
  'fore-1': forearmParts,
  'hand-0': handParts,
  'hand-1': handParts,
  spade: spadeParts,
} as const
export type Piece = keyof typeof PIECES

/**
 * The digger, its pieces loose at the origin until `applyStance` poses them.
 * One mesh a piece, all of one material. Posed at rest it stands inside the
 * box `walk.ts` moves, spade and hat brim included, so it is never drawn into
 * soil it is not in; `figure_test.ts` holds it there.
 */
export function buildDigger(): THREE.Group {
  const group = new THREE.Group()
  group.name = 'digger'
  const material = new THREE.MeshLambertMaterial({ vertexColors: true })
  for (const [name, parts] of Object.entries(PIECES)) {
    const geometry = mergeGeometries(parts())
    if (name === 'head') geometry?.scale(HEAD, HEAD, HEAD)
    if (!geometry) throw new Error(`the digger's ${name} has parts that do not merge`)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.name = name
    group.add(mesh)
  }
  return group
}
