// The digger as it is drawn, in every pose the game puts it in.
//
//   npx tsx voxel-digger/figure_test.ts
//
// The rules move a box 0.6 across and 1.7 high, or 0.9 ducked. A figure that
// stood outside it would be drawn in soil it is not in. And a jointed figure
// can come apart in ways a picture from behind does not show: a hand short
// of the spade, a boot under the lawn. So every vertex is measured, through
// whole strides and whole digs.
import * as THREE from 'three'
import { DIGGER_BOX, SPADE_LENGTH, buildDigger, type Piece } from './figure'
import { DIGGER } from './palette'
import { DIG_LIFT, DIG_TIME, DIP_LIFT, DIP_TIME, REST, SQUAT_HEIGHT, applyStance, digPose, swingOf, thrustPose, type P3, type Stance } from './pose'
import { REACH, STAND_HEIGHT } from './walk'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const figure = buildDigger()
const still: Stance = { stride: 0, step: 0, aloft: 0, squat: 0, spade: REST }
/** Poses the figure; how far its worst limb stretched, and the box every vertex is in. */
function pose(stance: Partial<Stance>) {
  const stretch = applyStance(figure, { ...still, ...stance })
  figure.updateMatrixWorld(true)
  return { stretch, box: new THREE.Box3().setFromObject(figure, true) }
}
const piece = (name: Piece) => figure.getObjectByName(name) as THREE.Mesh
const boxOf = (name: Piece) => new THREE.Box3().setFromObject(piece(name), true)
const strides = Array.from({ length: 48 }, (_, i) => (i / 48) * Math.PI * 2)
const moments = Array.from({ length: 51 }, (_, i) => (i / 50) * DIG_TIME)

// ------------------------------------------------- at rest, in its box

const [W, H, D] = DIGGER_BOX
const outside = (b: THREE.Box3) => Math.max(b.max.x - W / 2, -W / 2 - b.min.x, b.max.z - D / 2, -D / 2 - b.min.z, b.max.y - H, -b.min.y)
{
  const over = outside(pose({}).box)
  const { box } = pose({})
  check(`at rest the digger stands inside its ${DIGGER_BOX.join('×')} box, spade and hat included`, over <= 1e-6, over > 0 ? `${over.toFixed(3)} over` : 'inside')
  check('and fills its height, within a tenth', box.max.y > H * 0.9, `${box.max.y.toFixed(2)} of ${H}`)
  const out = outside(pose({ spade: digPose({ x: 0, y: 0, z: -1 }, 0.4, false) }).box)
  check('the control: a spade swung out to toss the soil is outside it', out > 0.1, `${out.toFixed(3)} over`)
  const squat = pose({ squat: 1 }).box
  check('squatting, it is as high as the game takes it to be, and lower than standing', Math.abs(squat.max.y - SQUAT_HEIGHT) < 0.03 && SQUAT_HEIGHT < STAND_HEIGHT * 0.8 && squat.min.y > -1e-6, `${squat.max.y.toFixed(3)} against ${SQUAT_HEIGHT}`)
}

// ------------------------------------------------- walking

{
  let low = 0
  let float = 0
  let stretch = 1
  let bend = 0
  let shaft = 9
  for (const stride of strides) {
    const p = pose({ stride, step: 1 })
    stretch = Math.max(stretch, p.stretch)
    const soles = [boxOf('boot-0').min.y, boxOf('boot-1').min.y]
    low = Math.min(low, ...soles)
    float = Math.max(float, Math.min(...soles))
    const thigh = new THREE.Vector3(0, -1, 0).applyQuaternion(piece('thigh-1').quaternion)
    const shin = new THREE.Vector3(0, -1, 0).applyQuaternion(piece('shin-1').quaternion)
    bend = Math.max(bend, thigh.angleTo(shin))
    shaft = Math.min(shaft, boxOf('spade').min.x - Math.max(boxOf('thigh-1').max.x, boxOf('shin-1').max.x, boxOf('boot-1').max.x))
  }
  check('walking, no boot goes into the ground and one is always on it', low > -0.012 && float < 0.012, `${low.toFixed(3)} at the lowest, ${float.toFixed(3)} at the most off it`)
  check('the knees bend, and no limb is stretched', bend > 0.7 && stretch < 1.001, `${bend.toFixed(2)} rad, ${stretch.toFixed(3)} times`)
  check('and the leg swings clear of the spade beside it', shaft > -0.02, `${shaft.toFixed(3)} between them`)
}

// ------------------------------------------------- digging

/** Faces in front of the digger that its spade reaches, from over its head to the floor of the hole it stands beside. */
const faces: P3[] = []
for (let y = -0.5; y <= 2; y += 0.25)
  for (let z = -1.2; z <= 0; z += 0.2) {
    const p = { x: 0, y, z }
    if (Math.hypot(y - H / 2, z) <= REACH && (z < -0.3 || y <= 0)) faces.push(p)
  }
{
  let stretch = 1
  let worst = ''
  let apart = 0
  let under = 0
  for (const face of faces)
    for (const reduced of [false, true])
      for (const t of moments) {
        const spade = digPose(face, t, reduced)
        const p = pose({ spade })
        if (p.stretch > stretch) {
          stretch = p.stretch
          worst = `y ${face.y}, z ${face.z.toFixed(1)}, ${t.toFixed(2)} s`
        }
        under = Math.min(under, boxOf('boot-0').min.y, boxOf('boot-1').min.y)
        // Once both hands are on it, each is on the shaft.
        if (swingOf(spade) < 0.3) continue
        const line = new THREE.Line3(new THREE.Vector3(spade.grip.x, spade.grip.y, spade.grip.z), new THREE.Vector3(spade.tip.x, spade.tip.y, spade.tip.z))
        for (const name of ['hand-0', 'hand-1'] as const)
          apart = Math.max(apart, line.closestPointToPoint(piece(name).position, true, new THREE.Vector3()).distanceTo(piece(name).position))
      }
  check(`through every dig of ${faces.length} faces, both hands are on the spade`, faces.length > 40 && apart < 1e-6, `at most ${apart.toFixed(3)} off it`)
  check('with no arm or leg stretched past a tenth', stretch < 1.1, `${stretch.toFixed(2)} times, ${worst}`)
  check('and the boots stay on the ground', under > -1e-6, under.toFixed(3))
}
{
  // The spade itself, as #215 had it.
  const targets = [{ x: 0, y: 0, z: -1 }, { x: 1, y: 0, z: 0 }, { x: 0.5, y: 0.5, z: 0 }, { x: 0, y: 1.5, z: -0.5 }]
  const misses = targets.map((t) => {
    const tip = digPose(t, 0.15, false).tip
    return Math.hypot(tip.x - t.x, tip.y - t.y, tip.z - t.z)
  })
  check('driven in, the blade’s tip is at the face it digs', misses.every((m) => m < 0.02), misses.map((m) => m.toFixed(3)).join(' '))
  const lengths = moments.map((t) => {
    const p = digPose(targets[0], t, false)
    return Math.hypot(p.tip.x - p.grip.x, p.tip.y - p.grip.y, p.tip.z - p.grip.z)
  })
  check('the spade never stretches or shrinks', lengths.every((l) => Math.abs(l - SPADE_LENGTH) < 1e-9))
  const ends = [digPose(targets[0], 0, false), digPose(targets[0], DIG_TIME, false), digPose(targets[0], DIP_TIME, true)]
  check('a scoop and a dip both start and end at rest', ends.every((p) => swingOf(p) < 1e-9))
  check('the cube goes as the spade comes out: after it is in, before it is back', DIG_LIFT > 0.15 && DIG_LIFT < DIG_TIME && DIP_LIFT > 0 && DIP_LIFT < DIP_TIME)
  const most = (reduced: boolean) => Math.max(...moments.map((t) => swingOf(digPose(targets[0], t, reduced))))
  check('under reduced motion a scoop is a dip: under half the swing', most(true) > 0 && most(true) < most(false) / 2, `${most(true).toFixed(2)} against ${most(false).toFixed(2)}`)
  const under = thrustPose({ x: 0, y: 0, z: 0 })
  check('a face under the feet is met at the front of the body, not through the legs', under.tip.z <= -0.31, `tip at z ${under.tip.z.toFixed(2)}`)
}

// ------------------------------------------------- its colours

{
  const allowed = Object.values(DIGGER).map((hex) => new THREE.Color(hex))
  let stray = 0
  /** Area by colour, of what faces a camera behind and above: what the player looks at. */
  const seen = new Map<string, number>()
  pose({})
  const eye = new THREE.Vector3(0, 0.5, 1).normalize()
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  figure.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    const g = o.geometry as THREE.BufferGeometry
    const [at, colour, index] = [g.getAttribute('position'), g.getAttribute('color'), g.index!]
    const names = Array.from({ length: at.count }, (_, i) => Object.keys(DIGGER)[allowed.findIndex((k) => Math.abs(k.r - colour.getX(i)) + Math.abs(k.g - colour.getY(i)) + Math.abs(k.b - colour.getZ(i)) < 1e-5)])
    stray += names.filter((n) => !n).length
    for (let i = 0; i < index.count; i += 3) {
      const [i0, i1, i2] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
      a.fromBufferAttribute(at, i0).applyMatrix4(o.matrixWorld)
      b.fromBufferAttribute(at, i1).applyMatrix4(o.matrixWorld)
      c.fromBufferAttribute(at, i2).applyMatrix4(o.matrixWorld)
      const facing = b.sub(a).cross(c.sub(a)).dot(eye) / 2
      if (facing > 0) seen.set(names[i0], (seen.get(names[i0]) ?? 0) + facing)
    }
  })
  check('it is drawn only in its palette’s colours', stray === 0, `${stray} vertices of another`)
  const order = [...seen].sort((x, y) => y[1] - x[1])
  check('and from behind it is overalls more than any other colour, the one held clear of the ground', order[0][0] === 'overalls', order.slice(0, 4).map(([n, v]) => `${n} ${v.toFixed(2)}`).join(', '))
}

if (!ok) {
  console.log('\nFIGURE CHECKS FAILED')
  process.exit(1)
}
console.log('\nALL FIGURE CHECKS PASS')
