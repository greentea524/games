// The wall scenery that tells the road's places apart (#187).
//
// The road is a tunnel, so there is no skyline to change. Each place gets a
// kind of structure mounted on the tunnel's upper wall: turbine wall panels,
// pipe runs, hanging vines, neon rails, and the far orbit's points of light.
// They are recycled along the path the same way the old tube's rings and ribs
// were, but they are never hoops, arches or gates — a hoop on the wall would
// be the one shape the game has taught the player to read as a thing to jump.
//
// ## Where a wall prop goes
//
// The tunnel is a cylinder of radius `TUBE_RADIUS` whose axis sits
// `TUBE_AXIS` above the deck. A prop is placed in the tube's cross-section at
// an angle `theta`, measured from the wall on the right, between 0.25 and
// pi - 0.25. The lowest such point is 1.8 u above the deck, well clear of the
// runner, the arch and the camera's line. Nothing is placed on the deck or at
// its edges, so no prop can be mistaken for a lane or an obstacle.
//
// `poseAt` is the course's own path, so a prop follows a bend round the
// tunnel. The path's right vector is what the lateral offset means, exactly as
// the chunk and obstacle placement uses it. The prop's local x is the wall's
// tangent and its local z is the path, so the rotation is a roll by
// `theta + pi / 2` followed by the path's yaw; `Object3D`'s YXZ order composes
// it in that order.
//
// The structural kinds — panels, pipes, the neon grid — are *rails*, not
// separate ornaments: every prop of those kinds is a piece 3.1 u long along
// the path on one of two fixed overhead lines, and they are spaced 3.2 u
// apart, so the pieces meet into two continuous runs. A row of small plates at
// random angles read as debris floating in the tunnel's dark; a rail reads as
// something built. The vines and the orbit's points of light stay discrete,
// because they are growth and distance rather than structure.
//
// The rails must stay continuous, but everything else is dealt from the hash
// of its absolute slot: vines differ in length and lean, stars in size, pipe
// runs in thickness. The old golden-angle walk gave every vine the same
// length and every star the same size, which made the 76.8 u pool read as one
// stamped pattern (#201).
//
// One `InstancedMesh` per kind, all allocated at load. `update` recycles only
// what is behind the runner, so a prop is fixed in the world once placed; the
// zone it belongs to is the zone at its own `s`, which is what puts the next
// place's pipes or vines in view before the wall has finished changing colour.
import * as THREE from 'three'
import { DECK_HALF } from './course'
import { hash01 } from './roadgen'
import { ZONES, zoneProp, type PropKind } from './zones'

/** The tunnel's radius, the same figure `game.ts` builds the walls with. */
const TUBE_RADIUS = 2.2
/** The tube's axis, `sqrt(R^2 - halfWidth^2)` above the deck. */
const TUBE_AXIS = Math.sqrt(TUBE_RADIUS * TUBE_RADIUS - DECK_HALF * DECK_HALF)

/** Props live on the upper wall: the lowest is 1.8 u over the deck. */
const THETA_MIN = 0.25
const THETA_MAX = Math.PI - 0.25
/** Just inside the wall, so a prop is not z-fighting with the cylinder. */
const WALL_INSET = 0.08

/**
 * Props in the air at once, and how far apart they are.
 *
 * The spacing is half a rail piece, because the two overhead lines alternate
 * by prop: each line gets a piece every 3.2 u, and the pieces are 3.1 u long.
 * This is also the pool's window: 48 * 1.6 = 76.8 u, well past the fog's 30.
 */
const PROP_COUNT = 48
const PROP_SPACING = 1.6
/** The two structural rails' angles from the wall on the right. */
const RAIL_THETA = 1.0
/** A rail piece's length along the path, leaving a 0.1 u joint. */
const RAIL_LENGTH = 3.1
/** A prop is recycled once it is this far behind the runner. */
const BEHIND = 8
/** The first prop's distance, ahead of the title's start. */
const START = 4

type Pose = { x: number; z: number; heading: number }
type PoseAt = (s: number) => Pose

interface Prop {
  s: number
  theta: number
}

export interface Scenery {
  /** Move the props the runner has passed to the far end. */
  update(playerS: number): void
  /** Put every prop back at the start, for a new course or a reset. */
  reset(): void
}

/**
 * The material for a zone's structure.
 *
 * The prop's own colour is at `PROP_LUMA`; the emissive is a floor so a wall
 * prop on a bend's dark side is still a structure rather than a smudge.
 */
function propMaterial(kind: PropKind, colour: THREE.Color): THREE.Material {
  if (kind === 'grid' || kind === 'stars') {
    // Neon and distant light are their own light source: unlit, so they keep
    // the exact luminance the zone table promised.
    return new THREE.MeshBasicMaterial({ color: colour })
  }
  return new THREE.MeshLambertMaterial({
    color: colour,
    emissive: colour.clone().multiplyScalar(0.18),
    flatShading: true,
  })
}

/** The geometry for a kind. The structural pieces run down the path. */
function propGeometry(kind: PropKind): THREE.BufferGeometry {
  switch (kind) {
    case 'panels':
      // An overhead light housing: a long, shallow plate along the rail.
      return new THREE.BoxGeometry(0.34, 0.07, RAIL_LENGTH)
    case 'pipes':
      // A run of pipe, its axis down the path. Two rails make a pair.
      return new THREE.CylinderGeometry(0.06, 0.06, RAIL_LENGTH, 8)
    case 'vines':
      // A hanging strip. Long in the radial direction, so it reaches down the
      // wall; narrow and thin so it reads as growth, not a barrier.
      return new THREE.BoxGeometry(0.13, 1.1, 0.045)
    case 'grid':
      // A neon rail down the wall: a strip, not a hoop.
      return new THREE.BoxGeometry(0.03, 0.05, RAIL_LENGTH)
    case 'stars':
      // A distant point of light, low-poly so it is a glint and not a ball.
      return new THREE.OctahedronGeometry(0.1, 0)
  }
}

export function createScenery(
  scene: THREE.Scene,
  poseAt: PoseAt,
  /** Which of `ZONES` the road at `s` is in. A stage is one zone throughout. */
  zoneIndex: (s: number) => number,
): Scenery {
  const props: Prop[] = []
  for (let i = 0; i < PROP_COUNT; i++) {
    // The angle is dealt from the prop's absolute slot in `rebuild`, so it
    // follows the prop when the pool recycles. The rail kinds override it.
    props.push({ s: START + i * PROP_SPACING, theta: 0 })
  }

  /** One instanced mesh per kind, with its zone's colour. */
  const meshes = new Map<PropKind, THREE.InstancedMesh>()
  for (const zone of ZONES) {
    const kind = zone.prop
    const c = zoneProp(zone)
    const colour = new THREE.Color(c.r, c.g, c.b)
    const mesh = new THREE.InstancedMesh(propGeometry(kind), propMaterial(kind, colour), PROP_COUNT)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.frustumCulled = false
    mesh.count = 0
    scene.add(mesh)
    meshes.set(kind, mesh)
  }

  const dummy = new THREE.Object3D()
  // Local roll first, then the path's yaw: see the header.
  dummy.rotation.order = 'YXZ'
  const radius = TUBE_RADIUS - WALL_INSET

  let nextS = START + PROP_COUNT * PROP_SPACING

  /** Rebuilds every instanced mesh from the props, one matrix per prop. */
  function rebuild(): void {
    const counts = new Map<PropKind, number>()
    for (const mesh of meshes.values()) mesh.count = 0
    for (const prop of props) {
      const kind = ZONES[zoneIndex(prop.s)].prop
      const mesh = meshes.get(kind)
      if (!mesh) continue
      const slot = counts.get(kind) ?? 0
      counts.set(kind, slot + 1)

      // The structural kinds sit on one of two fixed overhead rails, chosen
      // by the prop's position in the run so the sides alternate along the
      // path even after recycling. The vines and stars are dealt an angle of
      // their own from the same absolute slot.
      const index = Math.round((prop.s - START) / PROP_SPACING)
      const rail = kind === 'panels' || kind === 'pipes' || kind === 'grid'
      const onRightRail = index % 2 === 0
      const theta = rail
        ? onRightRail
          ? RAIL_THETA
          : Math.PI - RAIL_THETA
        : THETA_MIN + hash01(index, 0x7a11) * (THETA_MAX - THETA_MIN)

      const pose = poseAt(prop.s)
      const stretch = kind === 'vines' ? 0.7 + hash01(index, 0x7a12) * 0.8 : 1
      const star = kind === 'stars' ? 0.7 + hash01(index, 0x7a14) * 0.9 : 1
      const pipe = kind === 'pipes' ? 0.8 + hash01(index, 0x7a15) * 0.5 : 1
      // A vine hangs inward from the wall: shift its centre in by half its
      // length, so its outer end meets the wall instead of half the box being
      // hidden behind it. Every other prop is surface-mounted at the radius.
      const r = kind === 'vines' ? radius - 0.55 * stretch : radius
      const lx = Math.cos(theta) * r
      const y = TUBE_AXIS + Math.sin(theta) * r
      dummy.position.set(
        pose.x + Math.cos(pose.heading) * lx,
        y,
        pose.z - Math.sin(pose.heading) * lx,
      )
      dummy.scale.set(1, 1, 1)
      if (kind === 'pipes') {
        // The cylinder's local +y is its length. Stand it along the path.
        dummy.rotation.set(Math.PI / 2, pose.heading, 0)
        dummy.scale.set(pipe, 1, pipe)
      } else if (kind === 'stars') {
        dummy.rotation.set(0, pose.heading, 0)
        dummy.scale.setScalar(star)
      } else if (kind === 'vines') {
        // Local x tangent, local y radial, local z down the path. The small x
        // turn is the vine's lean along the wall, not a change to its root.
        const lean = (hash01(index, 0x7a13) * 2 - 1) * 0.22
        dummy.rotation.set(lean, pose.heading, theta + Math.PI / 2)
        dummy.scale.set(1, stretch, 1)
      } else {
        // Local x tangent, local y radial, local z down the path.
        dummy.rotation.set(0, pose.heading, theta + Math.PI / 2)
      }
      dummy.updateMatrix()
      mesh.setMatrixAt(slot, dummy.matrix)
      mesh.count = slot + 1
    }
    for (const mesh of meshes.values()) {
      mesh.instanceMatrix.needsUpdate = true
    }
  }

  function reset(): void {
    nextS = START + PROP_COUNT * PROP_SPACING
    for (let i = 0; i < props.length; i++) {
      props[i].s = START + i * PROP_SPACING
      props[i].theta = 0
    }
    rebuild()
  }

  function update(playerS: number): void {
    let moved = false
    for (const prop of props) {
      if (prop.s >= playerS - BEHIND) continue
      prop.s = nextS
      nextS += PROP_SPACING
      moved = true
    }
    if (moved) rebuild()
  }

  reset()

  return { update, reset }
}
