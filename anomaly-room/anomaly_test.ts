// Core fairness, visual detectability, box-fit, tiering, exit door, and
// player-safety checks for the Anomaly Room.
//
//   npx tsx anomaly-room/anomaly_test.ts
import * as THREE from 'three'
import {
  CANDIDATES,
  DOOR_ID,
  EXIT_DOOR,
  EYE,
  ROOM_HALF,
  SHELL_SOLIDS,
  applyMutation,
  homePose,
  type Candidate,
  type DifficultyTier,
  type Mutation,
  type Pose,
} from './room'
import {
  MISSES,
  ROUNDS,
  boundsOf,
  frustumOf,
  onScreen,
  pickRound,
  planNormalRounds,
  seeded,
  tierForRound,
} from './rounds'
import {
  applyPose,
  buildDoorOutline,
  buildExitDoor,
  buildModel,
  buildOutline,
  buildPlayerModel,
  resolveHit,
} from './models'
import {
  EYE_HEIGHT,
  PLAYER_HEIGHT,
  PLAYER_RADIUS,
  cameraPoseFor,
  circleObstacleContact,
  createPlayer,
  obstaclesFromPose,
  turnPlayer,
  type CameraView,
} from './player'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

// --- 1. Rule one: never mutate something on screen --------------------------

function look(yaw: number, pitch: number, aspect = 390 / 844): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(72, aspect, 0.05, 60)
  camera.position.set(EYE.x, EYE.y, EYE.z)
  camera.rotation.order = 'YXZ'
  camera.rotation.set(pitch, yaw, 0)
  camera.updateMatrixWorld()
  camera.updateProjectionMatrix()
  return camera
}

{
  const rng = seeded(20260908)
  let rounds = 0
  let onScreenPicks = 0
  for (const aspect of [390 / 844, 1440 / 900]) {
    for (let i = 0; i < 400; i++) {
      const camera = look(rng() * Math.PI * 2, (rng() - 0.5) * 2.4, aspect)
      const round = pickRound(camera, rng)
      if (!round) continue
      rounds++
      const before = homePose(round.candidate)
      if (onScreen(frustumOf(camera), before, round.pose)) onScreenPicks++
    }
  }
  check('rounds are drawn at all', rounds > 700, `${rounds} rounds over two aspect ratios`)
  check('nothing is ever mutated while it is on screen', onScreenPicks === 0, `${onScreenPicks} of ${rounds}`)
}

{
  const rng = seeded(20260908)
  let onScreenPicks = 0
  let rounds = 0
  for (let i = 0; i < 400; i++) {
    const camera = look(rng() * Math.PI * 2, (rng() - 0.5) * 2.4)
    const round = pickRound(camera, rng, { frustumFilter: false })
    if (!round) continue
    rounds++
    if (onScreen(frustumOf(camera), homePose(round.candidate), round.pose)) onScreenPicks++
  }
  check(
    'and without the frustum filter the check catches it',
    onScreenPicks > 20,
    `${onScreenPicks} of ${rounds} picks were in view`,
  )
}

{
  const rng = seeded(41)
  let shadowsSeen = 0
  let rounds = 0
  for (let i = 0; i < 600; i++) {
    const camera = look(rng() * Math.PI * 2, (rng() - 0.5) * 1.2)
    const round = pickRound(camera, rng, { shadowFilter: false })
    if (!round) continue
    rounds++
    if (onScreen(frustumOf(camera), homePose(round.candidate), round.pose)) shadowsSeen++
  }
  check(
    'culling the object but not its shadow is not enough',
    shadowsSeen > 5,
    `${shadowsSeen} of ${rounds} picks would have thrown a visible shadow`,
  )
}

{
  check(
    'a run never has to mutate the same thing twice',
    ROUNDS <= CANDIDATES.length,
    `${ROUNDS} rounds, ${CANDIDATES.length} candidates, ${MISSES} guesses`,
  )
  const everyTiered = CANDIDATES.every((c) => {
    const tiers = new Set(c.mutations.map((m) => m.tier))
    return tiers.has(1) && tiers.has(2) && tiers.has(3) && c.mutations.every((m) => m.summary.trim().length > 10)
  })
  check('every candidate covers difficulty tiers 1, 2 and 3 with descriptive summaries', everyTiered)
  const detailCount = CANDIDATES.flatMap((c) => c.mutations).filter((m) => m.kind === 'detail').length
  check(
    'the pool emphasises detail anomalies rather than deleting furniture',
    detailCount >= 20,
    `${detailCount} of ${CANDIDATES.flatMap((c) => c.mutations).length} mutations are object-detail tweaks`,
  )
}

// --- 2. Tiered escalation & "room is normal" round scheduling ---------------

{
  check(
    'round difficulty escalates from tier 1 -> 2 -> 3 across an 8-round run',
    tierForRound(0) === 1 &&
      tierForRound(1) === 1 &&
      tierForRound(2) === 2 &&
      tierForRound(4) === 2 &&
      tierForRound(5) === 3 &&
      tierForRound(7) === 3,
  )

  for (const tier of [1, 2, 3] as DifficultyTier[]) {
    let matched = 0
    for (let i = 0; i < 60; i++) {
      const round = pickRound(look((i / 60) * Math.PI * 2, 0), seeded(1000 + i), { tier })
      if (round && round.tier === tier) matched++
    }
    check(`pickRound honours tier ${tier} when candidates are out of view`, matched === 60, `${matched} of 60`)
  }

  let validPlans = 0
  for (let s = 0; s < 200; s++) {
    const plan = planNormalRounds(seeded(s))
    const list = [...plan].sort((a, b) => a - b)
    if (
      list.length === 2 &&
      !plan.has(0) &&
      !plan.has(1) &&
      list[0] >= 2 &&
      list[0] <= 4 &&
      list[1] >= 5 &&
      list[1] <= 7
    ) {
      validPlans++
    }
  }
  check(
    'every run schedules two normal ("nothing changed") rounds in rounds 3–5 and 6–8, never round 1 or 2',
    validPlans === 200,
    `${validPlans} of 200 seeds`,
  )
}

// --- 3. Rule two: every mutation is visually detectable ---------------------

interface StaticEntry {
  id: string
  mesh: THREE.Mesh
  box: THREE.Box3
}

function collectMeshes(root: THREE.Object3D): THREE.Mesh[] {
  root.updateMatrixWorld(true)
  const meshes: THREE.Mesh[] = []
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) meshes.push(obj as THREE.Mesh)
  })
  return meshes
}

function candidateMeshes(c: Candidate, pose: Pose): THREE.Mesh[] {
  const group = new THREE.Group()
  const main = modelOf(c, 'main', pose.variant)
  const twin = modelOf(c, 'twin', pose.variant)
  applyPose(main, twin, c, pose)
  if (main.visible) group.add(main)
  if (twin.visible) group.add(twin)
  return collectMeshes(group)
}

let cachedStaticEntries: StaticEntry[] | null = null
function staticEntries(): StaticEntry[] {
  if (cachedStaticEntries) return cachedStaticEntries
  const entries: StaticEntry[] = []
  const pushAll = (id: string, root: THREE.Object3D) => {
    for (const mesh of collectMeshes(root)) {
      entries.push({ id, mesh, box: new THREE.Box3().setFromObject(mesh) })
    }
  }
  const shell = new THREE.Object3D()
  for (const s of SHELL_SOLIDS) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(s.size.x, s.size.y, s.size.z),
      new THREE.MeshLambertMaterial({ color: s.colour }),
    )
    mesh.name = s.id
    mesh.position.set(s.position.x, s.position.y, s.position.z)
    shell.add(mesh)
  }
  pushAll('__shell__', shell)
  pushAll('__door__', buildExitDoor())
  for (const c of CANDIDATES) {
    for (const mesh of candidateMeshes(c, homePose(c))) {
      entries.push({ id: c.id, mesh, box: new THREE.Box3().setFromObject(mesh) })
    }
  }
  cachedStaticEntries = entries
  return entries
}

function modelOf(c: Candidate, role: 'main' | 'twin', variant: string | null): THREE.Object3D {
  if (CONTROLS.has(c.id)) {
    const group = new THREE.Group()
    group.userData.variant = variant
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(c.size.x, c.size.y, c.size.z),
      new THREE.MeshLambertMaterial({ color: c.colour }),
    )
    mesh.name = c.id
    mesh.userData.role = role
    group.add(mesh)
    return group
  }
  return buildModel(c, role, variant)
}
const CONTROLS = new Set(['hidden'])

const STEP = 0.008
const MAX_RAYS = 110

/**
 * Visual signature for a ray hit: candidate id + material diffuse/emissive
 * colours. Comparing this rather than only `hit.object.name` lets the check
 * measure genuine colour, lighting, and internal-part changes (clock hands,
 * painting moon, lamp glow, spilled mug, flipped braces) while still rejecting
 * hidden or microscopic changes.
 */
function visualSignature(hit: THREE.Intersection | undefined): string {
  if (!hit) return ''
  const mesh = hit.object as THREE.Mesh
  const mat = mesh.material as THREE.MeshLambertMaterial | undefined
  const col = mat?.color ? mat.color.getHex() : 0
  const em = mat?.emissive ? mat.emissive.getHex() : 0
  return `${mesh.name}:${col.toString(16)}:${em.toString(16)}`
}

function gridFrustum(
  eye: THREE.Vector3,
  forward: THREE.Vector3,
  right: THREE.Vector3,
  localUp: THREE.Vector3,
  spread: number,
  far: number,
): THREE.Frustum {
  const s = spread * 1.02
  const farPoint = eye.clone().addScaledVector(forward, far)
  const planeFrom = (normal: THREE.Vector3, point: THREE.Vector3) =>
    new THREE.Plane().setFromNormalAndCoplanarPoint(normal.normalize(), point)
  return new THREE.Frustum(
    planeFrom(forward.clone().multiplyScalar(s).sub(right), eye),
    planeFrom(forward.clone().multiplyScalar(s).add(right), eye),
    planeFrom(forward.clone().multiplyScalar(s).sub(localUp), eye),
    planeFrom(forward.clone().multiplyScalar(s).add(localUp), eye),
    planeFrom(forward.clone(), eye),
    planeFrom(forward.clone().negate(), farPoint),
  )
}

function closerHit(
  base: THREE.Intersection | undefined,
  cand: THREE.Intersection | undefined,
): THREE.Intersection | undefined {
  if (!base) return cand
  if (!cand) return base
  return cand.distance < base.distance ? cand : base
}

function spreadFor(eye: THREE.Vector3, before: THREE.Box3, after: THREE.Box3): number {
  const union = before.clone()
  if (!after.isEmpty()) union.union(after)
  const forward = union.getCenter(new THREE.Vector3()).sub(eye).normalize()
  let widest = 0
  const corner = new THREE.Vector3()
  for (const sx of ['min', 'max'] as const) {
    for (const sy of ['min', 'max'] as const) {
      for (const sz of ['min', 'max'] as const) {
        corner.set(union[sx].x, union[sy].y, union[sz].z).sub(eye)
        const along = corner.dot(forward)
        if (along <= 0) return 1.4
        widest = Math.max(widest, corner.clone().addScaledVector(forward, -along).length() / along)
      }
    }
  }
  return Math.max(0.04, widest * 1.3)
}

const HOME_OBSTACLES = CANDIDATES.flatMap((c) => obstaclesFromPose(c.id, homePose(c)))

/**
 * A reachable close-up standing spot in front of `candidate` (clear of walls
 * and furniture) since players can walk right up to inspect fine details like
 * clock hands, bin contents, and tabletop items.
 */
function closeVantageFor(candidate: Candidate): THREE.Vector3 {
  const toCenter = new THREE.Vector2(-candidate.position.x, -candidate.position.z)
  if (toCenter.length() < 0.01) toCenter.set(0, 1)
  else toCenter.normalize()
  const limit = ROOM_HALF - PLAYER_RADIUS - 0.1
  const baseDist = Math.hypot(candidate.size.x, candidate.size.z) / 2 + 0.85
  for (const extra of [0, 0.35, 0.7, 1.2]) {
    const x = Math.max(-limit, Math.min(limit, candidate.position.x + toCenter.x * (baseDist + extra)))
    const z = Math.max(-limit, Math.min(limit, candidate.position.z + toCenter.y * (baseDist + extra)))
    const blocked = HOME_OBSTACLES.some((o) => circleObstacleContact(x, z, PLAYER_RADIUS, o) !== null)
    if (!blocked) return new THREE.Vector3(x, EYE_HEIGHT, z)
  }
  return new THREE.Vector3(EYE.x, EYE.y, EYE.z)
}

function visibleChangeFrom(candidate: Candidate, mutation: Mutation, eye: THREE.Vector3): number {
  const before = homePose(candidate)
  const after = applyMutation(candidate, mutation)
  const boxBefore = boundsOf(before)
  const boxAfter = boundsOf(after)
  const union = boxBefore.clone()
  if (!boxAfter.isEmpty()) union.union(boxAfter)
  const centre = union.getCenter(new THREE.Vector3())
  const spread = spreadFor(eye, boxBefore, boxAfter)

  const forward = centre.clone().sub(eye).normalize()
  const up = Math.abs(forward.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)
  const right = new THREE.Vector3().crossVectors(forward, up).normalize()
  const localUp = new THREE.Vector3().crossVectors(right, forward)

  const n = Math.min(MAX_RAYS, Math.max(8, Math.ceil((2 * spread) / STEP)))
  const step = (2 * spread) / n
  const far = 60
  const frustum = gridFrustum(eye, forward, right, localUp, spread, far)

  const beforeMeshes = candidateMeshes(candidate, before)
  const afterMeshes = candidateMeshes(candidate, after)
  const backgroundMeshes = staticEntries()
    .filter((e) => e.id !== candidate.id && frustum.intersectsBox(e.box))
    .map((e) => e.mesh)

  const raycaster = new THREE.Raycaster()
  raycaster.far = far
  const dir = new THREE.Vector3()
  let changed = 0
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const u = (i + 0.5) * step - spread
      const w = (j + 0.5) * step - spread
      dir.copy(forward).addScaledVector(right, u).addScaledVector(localUp, w).normalize()
      raycaster.set(eye, dir)
      // Only rays touching the before or after candidate can differ; rays that
      // miss both hit the identical background in both scenes.
      const hitBefore = beforeMeshes.length ? raycaster.intersectObjects(beforeMeshes, false)[0] : undefined
      const hitAfter = afterMeshes.length ? raycaster.intersectObjects(afterMeshes, false)[0] : undefined
      if (!hitBefore && !hitAfter) continue
      const hitBg = backgroundMeshes.length ? raycaster.intersectObjects(backgroundMeshes, false)[0] : undefined
      if (visualSignature(closerHit(hitBg, hitBefore)) !== visualSignature(closerHit(hitBg, hitAfter))) {
        changed++
      }
    }
  }
  return changed * step * step
}

/** Best visible solid-angle change from either the room centre or a reachable close-up spot. */
function visibleChange(candidate: Candidate, mutation: Mutation): number {
  const centre = new THREE.Vector3(EYE.x, EYE.y, EYE.z)
  const fromCentre = visibleChangeFrom(candidate, mutation, centre)
  if (fromCentre >= DETECTABLE) return fromCentre
  return Math.max(fromCentre, visibleChangeFrom(candidate, mutation, closeVantageFor(candidate)))
}

const FOV = (72 * Math.PI) / 180
const NOTICEABLE_PX = 20
const DETECTABLE = Math.pow((NOTICEABLE_PX * FOV) / 800, 2)

for (const candidate of CANDIDATES) {
  const weakest = candidate.mutations
    .map((m) => ({ m, seen: visibleChange(candidate, m) }))
    .sort((x, y) => x.seen - y.seen)[0]
  check(
    `${candidate.label}: every anomaly is clearly visible from a reachable standing point`,
    weakest.seen >= DETECTABLE,
    `weakest is ${weakest.m.kind}${weakest.m.variant ? ':' + weakest.m.variant : ''} at ${(weakest.seen / DETECTABLE).toFixed(1)}x the floor`,
  )
}

{
  // Control 1: growing a flush wall-mounted object (the clock) along the axis
  // that runs into the masonry stays buried in the wall.
  const clock = CANDIDATES.find((c) => c.id === 'clock')
  if (!clock) throw new Error('the clock is gone from the room')
  const centre = new THREE.Vector3(EYE.x, EYE.y, EYE.z)
  const intoTheWall = visibleChangeFrom(
    clock,
    { kind: 'scale', tier: 2, factor: { x: 1, y: 1, z: 1.4 }, summary: 'control' },
    centre,
  )
  check(
    'control: a change buried inside a wall is caught',
    intoTheWall < DETECTABLE,
    `growing the clock into the north wall shows ${(intoTheWall / DETECTABLE).toFixed(2)}x the floor`,
  )

  // Control 2: an object occluded behind a larger crate.
  const hidden: Candidate = {
    id: 'hidden',
    label: 'a box behind the tall crate',
    position: { x: 4.1, y: 0.3, z: -4.5 },
    size: { x: 0.4, y: 0.6, z: 0.4 },
    colour: 0x333333,
    mutations: [],
  }
  CANDIDATES.push(hidden)
  const behind = visibleChangeFrom(
    hidden,
    { kind: 'move', tier: 2, offset: { x: 0, y: 0, z: 0.35 }, summary: 'control' },
    centre,
  )
  CANDIDATES.pop()
  check(
    'control: a change hidden behind a larger object is caught',
    behind < DETECTABLE,
    `${(behind / DETECTABLE).toFixed(2)}x the floor`,
  )

  // Control 3: a turn too small to find.
  const picture = CANDIDATES.find((c) => c.id === 'picture')
  if (!picture) throw new Error('the picture is gone from the room')
  const nudge = visibleChangeFrom(
    picture,
    { kind: 'turn', tier: 3, yaw: 0.05, summary: 'control' },
    centre,
  )
  check(
    'control: a turn too small to find is caught',
    nudge > 0 && nudge < DETECTABLE,
    `${(nudge / DETECTABLE).toFixed(2)}x the floor`,
  )

  // Control 4: a no-op detail mutation that changes nothing visually.
  const noop = visibleChange(picture, { kind: 'detail', tier: 3, variant: 'nonexistent', summary: 'control' })
  check('control: a no-op detail variant scores zero change', noop === 0, `${noop}`)
}

// --- 4. A change is to something the player has seen (#148) -----------------

for (const [name, aspect] of [['phone', 390 / 844], ['desktop', 16 / 9]] as const) {
  const opening = frustumOf(look(0, 0, aspect))
  const seen = new Set(CANDIDATES.filter((c) => opening.intersectsBox(boundsOf(homePose(c)))).map((c) => c.id))
  const N = 500
  let blind = 0
  let onSeen = 0
  let drawn = 0
  for (let i = 0; i < N; i++) {
    const unfiltered = pickRound(look(0, 0, aspect), seeded(i))
    if (unfiltered && !seen.has(unfiltered.candidate.id)) blind++
    const turned = pickRound(look(Math.PI, 0, aspect), seeded(i), { seen })
    if (turned) {
      drawn++
      if (seen.has(turned.candidate.id)) onSeen++
    }
  }
  check(
    `${name}: without the rule, round one changes something never seen — the check can tell`,
    blind === N,
    `${blind} of ${N} picks were outside the opening view of ${[...seen].join(', ')}`,
  )
  check(
    `${name}: with it, the player who has only seen the opening view waits while facing it`,
    pickRound(look(0, 0, aspect), seeded(1), { seen }) === null,
  )
  check(
    `${name}: and once they turn round, every change is to something they saw`,
    drawn === N && onSeen === N,
    `${onSeen} of ${drawn} picks`,
  )
}

// --- 5. Every model (home + all detail variants + exit door) fits its box ---

function overhang(model: THREE.Object3D, size: { x: number; y: number; z: number }): number {
  model.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(model, true)
  const h = { x: size.x / 2, y: size.y / 2, z: size.z / 2 }
  return Math.max(
    0,
    box.max.x - h.x,
    -h.x - box.min.x,
    box.max.y - h.y,
    -h.y - box.min.y,
    box.max.z - h.z,
    -h.z - box.min.z,
  )
}

const FIT = 1e-6
{
  let worst = { label: '', over: 0 }
  let checked = 0
  for (const c of CANDIDATES) {
    const variants: (string | null)[] = [
      null,
      ...c.mutations.filter((m) => m.kind === 'detail' && m.variant).map((m) => m.variant!),
    ]
    for (const v of variants) {
      const over = overhang(buildModel(c, 'main', v), c.size)
      checked++
      if (over > worst.over) worst = { label: `${c.label}${v ? ` (${v})` : ''}`, over }
    }
  }
  check(
    'every home model and every detail variant fits inside its candidate box',
    worst.over <= FIT,
    `${checked} models checked, largest overhang ${(worst.over * 1000).toFixed(2)} mm${worst.label ? ` on ${worst.label}` : ''}`,
  )

  const stool = CANDIDATES.find((c) => c.id === 'stool')
  if (!stool) throw new Error('the stool is gone from the room')
  const wide = buildModel(stool, 'main')
  wide.scale.set(1.05, 1, 1.05)
  const over = overhang(wide, stool.size)
  check('control: a model that pokes out of its box is caught', over > FIT, `${(over * 1000).toFixed(1)} mm past its box`)

  // Exit door fits inside EXIT_DOOR's box (centred at origin after removing position).
  const door = buildExitDoor()
  door.position.set(0, 0, 0)
  const doorOver = overhang(door, EXIT_DOOR.size)
  check('the south-wall exit door fits inside its box', doorOver <= FIT, `overhang ${(doorOver * 1000).toFixed(2)} mm`)
}

// --- 6. Raycasting: hidden twins, outlines, exit door -----------------------

function gameRoom(posed: Map<string, Pose>): THREE.Object3D {
  const root = new THREE.Object3D()
  for (const s of SHELL_SOLIDS) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(s.size.x, s.size.y, s.size.z))
    mesh.name = s.id
    mesh.position.set(s.position.x, s.position.y, s.position.z)
    root.add(mesh)
  }
  root.add(buildExitDoor())
  for (const c of CANDIDATES) {
    const main = buildModel(c, 'main')
    const twin = buildModel(c, 'twin')
    applyPose(main, twin, c, posed.get(c.id) ?? homePose(c))
    root.add(main, twin)
  }
  root.updateMatrixWorld(true)
  return root
}

const SHELL_IDS = new Set(SHELL_SOLIDS.map((s) => s.id))
const firstTouched = (hits: THREE.Intersection[]) => {
  const id = hits[0]?.object.name ?? null
  return id && SHELL_IDS.has(id) ? null : id
}

function tap(root: THREE.Object3D, at: THREE.Vector3) {
  const eye = new THREE.Vector3(EYE.x, EYE.y, EYE.z)
  const ray = new THREE.Raycaster(eye, at.clone().sub(eye).normalize())
  ray.far = 60
  return ray.intersectObject(root, true)
}

{
  const room = gameRoom(new Map())
  for (const o of room.children) if (!o.visible) o.position.set(0, 0, 0)
  room.updateMatrixWorld(true)
  const staged = tap(room, new THREE.Vector3(0.05, 0, 0.05))
  check(
    'with hidden twins under your feet, only the old rule spends a guess there',
    resolveHit(staged, SHELL_IDS, null) === null && firstTouched(staged) !== null,
    `old rule flags ${firstTouched(staged)}`,
  )

  // Tapping the exit door resolves cleanly to DOOR_ID.
  const doorHit = tap(room, new THREE.Vector3(EXIT_DOOR.position.x, EXIT_DOOR.position.y, EXIT_DOOR.position.z))
  check(
    'aiming at the south-wall exit door resolves to the door target',
    resolveHit(doorHit, SHELL_IDS, null) === DOOR_ID,
    `resolved to ${resolveHit(doorHit, SHELL_IDS, null)}`,
  )
}

{
  const clock = CANDIDATES.find((c) => c.id === 'clock')
  if (!clock) throw new Error('the clock is gone from the room')
  const aim = (frame: THREE.Object3D, halfW: number) => {
    const root = new THREE.Object3D()
    frame.visible = true
    root.add(frame)
    root.updateMatrixWorld(true)
    const from = new THREE.Vector3(halfW, 0, 1)
    const ray = new THREE.Raycaster(from, new THREE.Vector3(0, 0, -1))
    return ray.intersectObject(root, true).length
  }
  check('an object outline cannot be hit by a tap', aim(buildOutline(clock), clock.size.x / 2) === 0)
  check('the exit door outline cannot be hit by a tap', aim(buildDoorOutline(), EXIT_DOOR.size.x / 2) === 0)
  const plain = buildOutline(clock)
  plain.raycast = THREE.LineSegments.prototype.raycast
  check('control: an outline left in raycasting is caught', aim(plain, clock.size.x / 2) > 0)
}

// --- 7. Walked positions, 3rd-person frustum, avoid footprint, player model -

{
  const rng = seeded(20261214)
  const limit = ROOM_HALF - PLAYER_RADIUS - 0.5
  let rounds = 0
  let leaks = 0
  for (const view of ['first', 'third'] as CameraView[]) {
    for (let i = 0; i < 200; i++) {
      const p = createPlayer()
      p.x = (rng() * 2 - 1) * limit
      p.z = (rng() * 2 - 1) * limit
      turnPlayer(p, -rng() * Math.PI * 2, -(rng() - 0.5) * 2.0)
      const camPose = cameraPoseFor(p, view)
      const cam = new THREE.PerspectiveCamera(72, 16 / 9, 0.05, 60)
      cam.position.set(camPose.position.x, camPose.position.y, camPose.position.z)
      cam.rotation.order = 'YXZ'
      cam.rotation.set(camPose.pitch, camPose.yaw, 0)
      cam.updateMatrixWorld()
      cam.updateProjectionMatrix()
      const round = pickRound(cam, rng, { avoid: { x: p.x, z: p.z, radius: PLAYER_RADIUS } })
      if (!round) continue
      rounds++
      if (onScreen(frustumOf(cam), homePose(round.candidate), round.pose)) leaks++
    }
  }
  check(
    'nothing mutates on screen from walked positions in either 1st or 3rd person',
    rounds > 300 && leaks === 0,
    `${leaks} leak(s) over ${rounds} rounds`,
  )
}

{
  const bin = CANDIDATES.find((c) => c.id === 'bin')
  const twinMut = bin?.mutations.find((m) => m.kind === 'twin')
  if (!bin || !twinMut) throw new Error('bin twin mutation missing')
  const twinPose = applyMutation(bin, twinMut)
  if (!twinPose.twin) throw new Error('bin twin pose missing')
  const spot = twinPose.twin
  const cam = new THREE.PerspectiveCamera(72, 390 / 844, 0.05, 60)
  cam.position.set(spot.x, EYE.y, spot.z)
  cam.rotation.order = 'YXZ'
  cam.rotation.set(0, 0, 0)
  cam.updateMatrixWorld()
  cam.updateProjectionMatrix()

  const onlyBin = new Set([bin.id])
  let landedSafe = 0
  let landedControl = 0
  for (let i = 0; i < 200; i++) {
    const safe = pickRound(cam, seeded(i), {
      seen: onlyBin,
      avoid: { x: spot.x, z: spot.z, radius: PLAYER_RADIUS },
    })
    if (safe?.mutation.kind === 'twin') landedSafe++
    const unsafe = pickRound(cam, seeded(i), { seen: onlyBin })
    if (unsafe?.mutation.kind === 'twin') landedControl++
  }
  check(
    'a round never places a mutated object or twin on top of the player',
    landedSafe === 0,
    `${landedSafe} of 200 overlapped`,
  )
  check(
    'control: without the player-footprint guard it does',
    landedControl > 20,
    `${landedControl} of 200 placed the twin on the player`,
  )
}

{
  const rig = buildPlayerModel()
  rig.root.updateMatrixWorld(true)
  const box = new THREE.Box3().setFromObject(rig.root, true)
  const maxR = Math.hypot(
    Math.max(Math.abs(box.min.x), Math.abs(box.max.x)),
    Math.max(Math.abs(box.min.z), Math.abs(box.max.z)),
  )
  check(
    'the 3D player model fits inside its cylinder collider',
    box.min.y >= -1e-6 && box.max.y <= PLAYER_HEIGHT + 1e-6 && maxR <= PLAYER_RADIUS + 1e-6,
    `y [${box.min.y.toFixed(3)}, ${box.max.y.toFixed(3)}], corner radius ${maxR.toFixed(3)} <= ${PLAYER_RADIUS}`,
  )

  const ray = new THREE.Raycaster(new THREE.Vector3(0, 1.0, 2), new THREE.Vector3(0, 0, -1))
  const hits = ray.intersectObject(rig.root, true).length
  const plain = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.7, 0.3))
  plain.position.set(0, 0.85, 0)
  plain.updateMatrixWorld(true)
  const controlHits = ray.intersectObject(plain, true).length
  check(
    'raycasts pass straight through the player model (so tapping never hits it)',
    hits === 0 && controlHits > 0,
    `${hits} hit(s) on player vs ${controlHits} on plain control`,
  )
}

console.log(ok ? '\nALL ANOMALY ROOM CHECKS PASS' : '\nANOMALY ROOM CHECKS FAILED')
process.exit(ok ? 0 : 1)
