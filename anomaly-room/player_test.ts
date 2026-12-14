// Player walking, collision, head-bob, footsteps, and 1st/3rd person camera
// placement checks for the Anomaly Room.
//
//   npx tsx anomaly-room/player_test.ts
//
// Every invariant carries a control that degrades the rule and must fail,
// matching `anomaly_test.ts` and `voxel-digger/fly_test.ts`.
import { CANDIDATES, ROOM_HALF, ROOM_HEIGHT, applyMutation, homePose } from './room'
import { seeded } from './rounds'
import {
  BOB_AMPLITUDE_X,
  CAMERA_FOV,
  CAMERA_NEAR,
  CAM_HIDE_PLAYER_DIST,
  CAM_WALL_MARGIN,
  EYE_HEIGHT,
  PITCH_LIMIT,
  PLAYER_RADIUS,
  STEP_DISTANCE,
  WALK_SPEED,
  cameraPoseFor,
  circleObstacleContact,
  createPlayer,
  nearCornerDistance,
  obstaclesFromPose,
  stepPlayer,
  turnPlayer,
  type Obstacle,
} from './player'

let ok = true
const check = (name: string, pass: boolean, note?: string) => {
  if (!pass) ok = false
  console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}${note ? ' — ' + note : ''}`)
}

const roomObstacles = (): Obstacle[] =>
  CANDIDATES.flatMap((c) => obstaclesFromPose(c.id, homePose(c)))

// --- 1. Near plane stays inside the player body -----------------------------

{
  const aspects = [0.3, 390 / 844, 0.75, 1, 4 / 3, 16 / 9, 21 / 9, 32 / 9, 4]
  const clearance = PLAYER_RADIUS - BOB_AMPLITUDE_X
  const corners = aspects.map((a) => nearCornerDistance(CAMERA_NEAR, CAMERA_FOV, a))
  check(
    'near plane stays inside the player body (with lateral bob) at every aspect ratio',
    corners.every((d) => d <= clearance),
    `max corner ${Math.max(...corners).toFixed(3)} m <= ${clearance.toFixed(3)} m`,
  )
  const bad = aspects.map((a) => nearCornerDistance(0.5, CAMERA_FOV, a))
  check(
    'control: a 0.5 m near plane pokes past the body at every aspect ratio',
    bad.every((d) => d > clearance),
    `min corner ${Math.min(...bad).toFixed(3)} m`,
  )
}

// --- 2. Frame-rate independence & normalized diagonal speed -----------------

{
  const rates = [12, 20, 60, 240]
  const results = rates.map((fps) => {
    const p = createPlayer()
    const dt = 1 / fps
    for (let i = 0; i < fps; i++) stepPlayer(p, { forward: 1, strafe: 1 }, dt, [])
    return { fps, x: p.x, z: p.z, speed: Math.hypot(p.vx, p.vz) }
  })
  const spread = Math.max(
    ...results.map((r) => Math.hypot(r.x - results[0].x, r.z - results[0].z)),
  )
  const peakSpeed = Math.max(...results.map((r) => r.speed))
  check(
    'walking in open space agrees across 12, 20, 60 and 240 fps',
    spread < 1e-9,
    `max spread ${spread.toExponential(2)} m`,
  )
  check(
    'diagonal movement never exceeds WALK_SPEED',
    peakSpeed <= WALK_SPEED + 1e-9,
    `peak ${peakSpeed.toFixed(4)} vs ${WALK_SPEED}`,
  )
}

// --- 3. Wall clamping, no tunnelling on stalls, smooth sliding --------------

{
  const limit = ROOM_HALF - PLAYER_RADIUS
  const dirs: [string, number, number][] = [
    ['north', 1, 0],
    ['south', -1, 0],
    ['east', 0, 1],
    ['west', 0, -1],
  ]
  let escaped = 0
  for (const [, f, s] of dirs) {
    const p = createPlayer()
    for (let i = 0; i < 4; i++) stepPlayer(p, { forward: f, strafe: s }, 2.0, [])
    if (Math.abs(p.x) > limit + 1e-5 || Math.abs(p.z) > limit + 1e-5) escaped++
  }
  check('a 2 s frame stall never pushes the player outside any room wall', escaped === 0)

  // Narrow divider right in front of the player: substeps stop on the near side,
  // whereas stepping once per frame (`substep: Infinity`) tunnels clean through.
  const thinWall: Obstacle[] = [{ id: 'divider', x: 0, z: -1.0, halfX: 2.0, halfZ: 0.12, yaw: 0 }]
  const safe = createPlayer()
  safe.z = -0.35
  stepPlayer(safe, { forward: 1, strafe: 0 }, 0.8, thinWall)

  const tunnelled = createPlayer()
  tunnelled.z = -0.35
  stepPlayer(tunnelled, { forward: 1, strafe: 0 }, 0.8, thinWall, { substep: Infinity })

  check(
    'substeps prevent tunnelling through a thin obstacle during a frame stall',
    safe.z >= -1.0 + 0.12 + PLAYER_RADIUS - 1e-5,
    `stopped at z = ${safe.z.toFixed(3)}`,
  )
  check(
    'control: without substeps the same stall tunnels past the obstacle',
    tunnelled.z < -1.0 - 0.12,
    `tunnelled to z = ${tunnelled.z.toFixed(3)}`,
  )

  // Sliding at an angle along a rotated furniture face (the crate, yaw 0.3).
  const crate = CANDIDATES.find((c) => c.id === 'crate')
  if (!crate) throw new Error('crate missing')
  const crateObs = obstaclesFromPose(crate.id, homePose(crate))
  const slider = createPlayer()
  slider.x = crate.position.x + 1.0
  slider.z = crate.position.z + 0.3
  slider.yaw = Math.PI / 3 // angled into the crate's east face
  const sticker = { ...slider }
  let overlapped = false
  for (let i = 0; i < 60; i++) {
    stepPlayer(slider, { forward: 1, strafe: 0 }, 1 / 60, crateObs)
    if (circleObstacleContact(slider.x, slider.z, PLAYER_RADIUS - 1e-4, crateObs[0])) overlapped = true
    stepPlayer(sticker, { forward: 1, strafe: 0 }, 1 / 60, crateObs, { slide: false })
  }
  const slid = Math.hypot(slider.x - (crate.position.x + 1.0), slider.z - (crate.position.z + 0.3))
  const stuck = Math.hypot(sticker.x - (crate.position.x + 1.0), sticker.z - (crate.position.z + 0.3))
  check(
    'player slides cleanly along rotated furniture without overlapping it',
    !overlapped && slid > stuck + 0.3,
    `slid ${slid.toFixed(2)} m vs control ${stuck.toFixed(2)} m`,
  )
}

// --- 4. Walkable rug, overhead clock, vanished and twinned props ------------

{
  const obs = roomObstacles()
  check(
    'starting position (0, 0) is clear of every piece of furniture',
    obs.every((o) => circleObstacleContact(0, 0, PLAYER_RADIUS, o) === null),
  )

  const rug = CANDIDATES.find((c) => c.id === 'rug')
  const clock = CANDIDATES.find((c) => c.id === 'clock')
  const bin = CANDIDATES.find((c) => c.id === 'bin')
  if (!rug || !clock || !bin) throw new Error('missing expected room candidates')

  check('the rug produces no blocking obstacle', obstaclesFromPose(rug.id, homePose(rug)).length === 0)
  check('the high wall clock produces no blocking obstacle', obstaclesFromPose(clock.id, homePose(clock)).length === 0)

  // Walk right across the centre of the rug at (0, 1.8).
  const walker = createPlayer()
  for (let i = 0; i < 90; i++) stepPlayer(walker, { forward: -1, strafe: 0 }, 1 / 60, obs)
  check(
    'the player walks freely across the rug',
    walker.z > rug.position.z + 0.5,
    `reached z = ${walker.z.toFixed(2)} (rug at z = ${rug.position.z})`,
  )

  const vanished = applyMutation(bin, { kind: 'vanish' })
  check('a vanished object leaves no obstacle behind', obstaclesFromPose(bin.id, vanished).length === 0)

  const twinMut = bin.mutations.find((m) => m.kind === 'twin')
  if (!twinMut) throw new Error('bin twin mutation missing')
  const twinned = applyMutation(bin, twinMut)
  check('a twinned object produces two solid obstacles', obstaclesFromPose(bin.id, twinned).length === 2)
}

// --- 5. Footsteps, head-bob, wall pushing, and reduced motion ---------------

{
  const p = createPlayer()
  const feet: number[] = []
  let maxBob = 0
  for (let i = 0; i < 120; i++) {
    const res = stepPlayer(p, { forward: 1, strafe: 0 }, 1 / 60, [])
    if (res.stepped) feet.push(res.foot)
    maxBob = Math.max(maxBob, Math.abs(p.bobY))
  }
  const alternates = feet.length >= 3 && feet.every((f, i) => i === 0 || f !== feet[i - 1])
  check(
    'walking in open space triggers alternating footsteps and head-bob',
    alternates && maxBob > 0.01 && p.distance >= STEP_DISTANCE * 3,
    `${feet.length} steps (${feet.join(',')}), peak bob ${(maxBob * 1000).toFixed(1)} mm`,
  )

  // Pushing straight into the north wall should neither bob nor play footsteps.
  const wallPusher = createPlayer()
  wallPusher.z = -(ROOM_HALF - PLAYER_RADIUS)
  let wallSteps = 0
  let wallBob = 0
  let wallMoved = 0
  for (let i = 0; i < 60; i++) {
    const res = stepPlayer(wallPusher, { forward: 1, strafe: 0 }, 1 / 60, [])
    if (res.stepped) wallSteps++
    wallMoved += res.moved
    wallBob = Math.max(wallBob, Math.abs(wallPusher.bobY))
  }
  check(
    'pushing into a wall produces zero displacement, footsteps, or head-bob',
    wallMoved < 1e-6 && wallSteps === 0 && wallBob === 0,
    `moved ${wallMoved.toFixed(5)}, steps ${wallSteps}, bob ${wallBob}`,
  )

  // Reduced motion walks the exact same distance, but holds head-bob at zero.
  const stillHead = createPlayer()
  let reducedBob = 0
  let reducedSteps = 0
  for (let i = 0; i < 120; i++) {
    const res = stepPlayer(stillHead, { forward: 1, strafe: 0 }, 1 / 60, [], { reducedMotion: true })
    if (res.stepped) reducedSteps++
    reducedBob = Math.max(reducedBob, Math.abs(stillHead.bobX), Math.abs(stillHead.bobY))
  }
  check(
    'prefers-reduced-motion zeroes head-bob while walking the exact same distance',
    Math.abs(stillHead.distance - p.distance) < 1e-9 && reducedSteps === feet.length && reducedBob === 0,
    `distance ${stillHead.distance.toFixed(2)} m, max bob ${reducedBob}`,
  )
}

// --- 6. First-person and third-person camera rig ----------------------------

{
  const p = createPlayer()
  const fp = cameraPoseFor(p, 'first')
  check(
    'first-person camera sits at EYE_HEIGHT and hides the player mesh',
    fp.position.x === 0 && fp.position.y === EYE_HEIGHT && fp.position.z === 0 && !fp.showPlayer,
  )

  const tp = cameraPoseFor(p, 'third')
  check(
    'third-person camera pulls behind the right shoulder and shows the player mesh',
    tp.position.z > 1.5 && tp.position.x > 0.2 && tp.showPlayer,
    `pos (${tp.position.x.toFixed(2)}, ${tp.position.y.toFixed(2)}, ${tp.position.z.toFixed(2)})`,
  )

  // Back tight against the south wall facing north: camera clamps inside and hides player mesh.
  const backed = createPlayer()
  backed.z = ROOM_HALF - PLAYER_RADIUS
  const tight = cameraPoseFor(backed, 'third')
  check(
    'backing tight against a wall hides the player mesh so the camera never clips inside it',
    tight.headDistance < CAM_HIDE_PLAYER_DIST && !tight.showPlayer,
    `headDistance ${tight.headDistance.toFixed(2)} m < ${CAM_HIDE_PLAYER_DIST}`,
  )

  // 500 random valid positions + all 4 corners at extreme pitches.
  const rng = seeded(20261214)
  const limit = ROOM_HALF - PLAYER_RADIUS
  const camLimitXZ = ROOM_HALF - CAM_WALL_MARGIN + 1e-6
  let clampedOut = 0
  let unclampedOut = 0
  const samples: { x: number; z: number; yaw: number; pitch: number }[] = [
    { x: limit, z: limit, yaw: 0, pitch: 0 },
    { x: -limit, z: limit, yaw: -0.6, pitch: -PITCH_LIMIT },
    { x: limit, z: -limit, yaw: Math.PI, pitch: PITCH_LIMIT },
    { x: -limit, z: -limit, yaw: Math.PI * 0.75, pitch: 0.4 },
  ]
  for (let i = 0; i < 500; i++) {
    samples.push({
      x: (rng() * 2 - 1) * limit,
      z: (rng() * 2 - 1) * limit,
      yaw: rng() * Math.PI * 2,
      pitch: (rng() * 2 - 1) * PITCH_LIMIT,
    })
  }
  const outside = (pos: { x: number; y: number; z: number }) =>
    Math.abs(pos.x) > camLimitXZ ||
    Math.abs(pos.z) > camLimitXZ ||
    pos.y < CAM_WALL_MARGIN - 1e-6 ||
    pos.y > ROOM_HEIGHT - CAM_WALL_MARGIN + 1e-6

  for (const s of samples) {
    const q = createPlayer()
    q.x = s.x
    q.z = s.z
    turnPlayer(q, -s.yaw, -s.pitch)
    if (outside(cameraPoseFor(q, 'third').position)) clampedOut++
    if (outside(cameraPoseFor(q, 'third', { clampToRoom: false }).position)) unclampedOut++
  }
  check(
    'third-person camera always stays strictly inside the room shell',
    clampedOut === 0,
    `${clampedOut} of ${samples.length} escaped`,
  )
  check(
    'control: without room clamping, the third-person camera leaves the room',
    unclampedOut > 100,
    `${unclampedOut} of ${samples.length} escaped`,
  )
}

console.log(ok ? '\nALL PLAYER CHECKS PASS' : '\nPLAYER CHECKS FAILED')
process.exit(ok ? 0 : 1)
