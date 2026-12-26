// The Anomaly Room (#114), on the standalone stage (#118).
//
// You stand in a room and look around. Each round something changes while it
// is out of your view; find it and flag it. There is no simulation here at
// all — no physics, no spawning, no generation — which #114 notes is what
// makes this the cheapest of the 3D games to build correctly and the one where
// the effort goes entirely into atmosphere.
//
// The lighting is doing more work than it looks. #114 called this out when the
// look changed: the four-tone GameBoy palette used to flatten the room and
// make silhouette changes read for free, and in full colour that has to be
// earned. So the value range is deliberately narrow, the key light is hard and
// directional, and objects cast and receive shadows — which means a moved
// object changes its shadow as well as its position, and that second cue is
// most of what makes a small change findable at all.
import * as THREE from 'three'
import { createStage3D, lambertIntensity, type Stage3D } from '../shared/stage3d'
import { prefersReducedMotion } from '../shared/motion'
import {
  CANDIDATES,
  DOOR_ID,
  KEY_LIGHT,
  ROOM_HALF,
  SHELL_SOLIDS,
  homePose,
  type Candidate,
  type Pose,
} from './room'
import {
  MISSES,
  ROUNDS,
  boundsOf,
  frustumOf,
  makeNormalRound,
  pickRound,
  planNormalRounds,
  seeded,
  tierForRound,
  type ActiveRound,
  type Rng,
} from './rounds'
import {
  animatePlayerRig,
  applyPose,
  buildDoorOutline,
  buildExitDoor,
  buildModel,
  buildOutline,
  buildPlayerModel,
  resolveHit,
} from './models'
import {
  CAMERA_FAR,
  CAMERA_FOV,
  CAMERA_NEAR,
  PLAYER_RADIUS,
  cameraPoseFor,
  createPlayer,
  obstaclesFromPose,
  resetPlayer,
  stepPlayer,
  turnPlayer,
  type CameraView,
  type MoveInput,
  type Obstacle,
} from './player'

/** How long the room sits unchanged at the start of a round, in seconds. */
const SETTLE = 0.6

/** How long "show objects" keeps every outline up, in seconds (#176). */
const SHOW_ALL_TIME = 2.5

/**
 * How long an object must have been on screen, in total, before a round may
 * change it (#148). Long enough that a fast sweep past it does not count as
 * having looked; short enough that a player who turns slowly once round the
 * room has seen everything in it.
 */
export const SEEN_TIME = 0.3

export { MISSES, ROUNDS }
export type { CameraView }

/**
 * `study` opens every run (#148): the player looks round and learns the room,
 * and nothing changes until they say they are ready.
 */
export type Phase = 'study' | 'looking' | 'right' | 'wrong' | 'over' | 'won'

export interface AnomalyGame {
  stage: Stage3D
  round(): number
  misses(): number
  phase(): Phase
  /**
   * Yaw, pitch and roll of the head, radians.
   *
   * Roll is reported although nothing sets it, because it is the symptom of
   * the one mistake this camera can make: with the default rotation order,
   * pitching after a yaw tips the horizon, and the room slowly rolls as you
   * look around. A number that should always be zero is worth being able to
   * assert on.
   */
  look(): { yaw: number; pitch: number; roll: number }
  /**
   * Turns the head. Positive `dYaw` looks right, positive `dPitch` looks down,
   * and pitch is clamped.
   *
   * The sign convention is stated because the input paths use it: under
   * pointer lock the mouse *is* the head, so moving it right looks right; a
   * touch drag moves the camera with the finger, so dragging right also looks
   * right and dragging down looks down.
   */
  turn(dYaw: number, dPitch: number): void
  /**
   * Flags whatever is under a normalised viewport point, 0..1 from the top
   * left. Returns what was hit, or null for nothing.
   */
  flag(nx: number, ny: number): { id: string; correct: boolean } | null
  /**
   * What is under a normalised viewport point, or null for nothing and for the
   * room's own shell.
   *
   * Exactly what `flag` would act on, deliberately: a QA suite that located
   * objects by its own copy of the projection would be checking its own
   * arithmetic, and one that located them by a different rule than the game
   * uses could pass while tapping did the wrong thing.
   */
  probe(nx: number, ny: number): string | null
  /** What the current round changed (or the exit door on a normal round). */
  anomaly(): { id: string; label: string; kind: string; summary: string; tier: number } | null
  /** True once the round has armed (anomaly applied, or normal round ready). */
  armed(): boolean
  /** QA helper: marks `roundIndex` (0-based) as a "room is normal" round for deterministic checks. */
  scheduleNormalForQA(roundIndex: number): void
  /**
   * Says where the finger or mouse is, as a normalised viewport point, or
   * nulls for nowhere. Whatever can be flagged there is outlined; returns its
   * name, or null for the room itself.
   */
  point(nx: number | null, ny: number | null): string | null
  /** The id of the object currently outlined under the pointer, if any. */
  pointed(): string | null
  /** Its name, as the round summary would say it: "the clock". */
  pointedLabel(): string | null
  /** Outlines everything that can be flagged, for a couple of seconds. */
  showSelectable(): void
  /** How many outlines are on screen now. */
  outlined(): number
  /** Candidates that have been on screen long enough to count as seen. */
  seen(): string[]
  /** Current camera perspective: `'first'` (default) or `'third'`. */
  view(): CameraView
  /** Switches between first-person and third-person camera views. */
  setView(view: CameraView): void
  /** Toggles between `'first'` and `'third'` and returns the new view. */
  toggleView(): CameraView
  /** Sets desired horizontal walking input (each in −1..1). */
  setMove(forward: number, strafe: number): void
  /** The player's world position on the room floor. */
  position(): { x: number; y: number; z: number }
  /** Where the active camera is currently rendered from. */
  cameraPosition(): { x: number; y: number; z: number }
  /** True when the 3D player character mesh is currently visible. */
  playerVisible(): boolean
  /** Decorative walking head-bob and distance walked, for `qa:motion`. */
  motionSample(): { bobY: number; distance: number }
  /** Fires whenever walking completes a footstep stride (`0` left, `1` right). */
  onStep(fn: (foot: 0 | 1) => void): void
  /** Ends the study phase. Nothing changes before this. */
  ready(): void
  next(): void
  restart(): void
  onChange(fn: () => void): void
  dispose(): void
}

const COLOURS = {
  background: 0x07090b,
  fog: 0x0a0d10,
}

export function createGame(parent: HTMLElement, seed = Date.now()): AnomalyGame {
  const stage = createStage3D({ parent, label: 'A furnished room, seen from inside. One thing in it changes each round.', background: COLOURS.background, drawOnChange: true })
  // Shadows are off by default and are not a flourish here: a moved object
  // that takes its shadow with it is the second cue, and on a small change it
  // is the one the eye actually catches. Soft, because a hard-edged 1024px map
  // in a ten-metre room shows its own stair-stepping.
  stage.renderer.shadowMap.enabled = true
  stage.renderer.shadowMap.type = THREE.PCFSoftShadowMap

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(COLOURS.background)
  // Fog, but barely. It is not for distance — the far wall is ten metres away
  // — it is to take the last of the contrast out of the far corners so the
  // room feels deeper than it is. The first pass started it at six metres,
  // which crushed the whole far half of a ten-metre room to black: atmospheric
  // in a screenshot, unplayable in a game about noticing small changes.
  scene.fog = new THREE.Fog(COLOURS.fog, 11, 34)

  const camera = new THREE.PerspectiveCamera(CAMERA_FOV, 1, CAMERA_NEAR, CAMERA_FAR)
  // YXZ so yaw is applied before pitch. With the default XYZ order, pitching
  // after a yaw rolls the horizon, and the room tips as you look around.
  camera.rotation.order = 'YXZ'
  stage.track(camera)

  // A hard, directional key with a lower ambient. The ratio between them is
  // the atmosphere: raise the ambient far enough and the room turns into a
  // diagram. It was raised once, in #149, and measured: the walls the player
  // faces first sit outside the key's reach, and at 0.34 they averaged 34 of
  // 255 — moody in a screenshot, too dark to study a room in.
  scene.add(new THREE.AmbientLight(0x8b949c, lambertIntensity(0.62)))
  const key = new THREE.DirectionalLight(0xffe6c4, lambertIntensity(0.95))
  // From `room.ts`, because the round picker projects shadows along this same
  // vector to decide what is safe to change. Two copies of it would drift.
  key.position.set(KEY_LIGHT.position.x, KEY_LIGHT.position.y, KEY_LIGHT.position.z)
  key.target.position.set(KEY_LIGHT.target.x, KEY_LIGHT.target.y, KEY_LIGHT.target.z)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  const shadowCam = key.shadow.camera
  shadowCam.left = -ROOM_HALF - 1
  shadowCam.right = ROOM_HALF + 1
  shadowCam.top = ROOM_HALF + 1
  shadowCam.bottom = -ROOM_HALF - 1
  shadowCam.near = 0.5
  shadowCam.far = 22
  key.shadow.bias = -0.0015
  scene.add(key)
  scene.add(key.target)
  // A cool bounce from the opposite corner, so the shadowed side of an object
  // is dim rather than black — a silhouette with no interior reads as a hole.
  // It is also the only direct light the north and west walls get, because
  // the key comes from their side of the room, so it carries more of the
  // room's brightness than its name suggests. No shadows: the round picker
  // reasons about the key's alone.
  const bounce = new THREE.DirectionalLight(0x9fb0c0, lambertIntensity(0.5))
  bounce.position.set(4.5, 1.6, 4)
  scene.add(bounce)

  const room = new THREE.Group()
  scene.add(room)

  // Placed directly on the scene rather than inside `room`, so object
  // raycasting (`room.children`) never encounters the character mesh even in
  // addition to per-mesh raycast disabling.
  const playerRig = buildPlayerModel()
  scene.add(playerRig.root)

  const shellIds = new Set<string>()
  for (const solid of SHELL_SOLIDS) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(solid.size.x, solid.size.y, solid.size.z),
      new THREE.MeshLambertMaterial({ color: solid.colour }),
    )
    mesh.position.set(solid.position.x, solid.position.y, solid.position.z)
    mesh.receiveShadow = true
    mesh.name = solid.id
    room.add(mesh)
    shellIds.add(solid.id)
  }

  /** One candidate's models: the object, and the copy a `twin` round makes. */
  interface Piece {
    candidate: Candidate
    mesh: THREE.Object3D
    twin: THREE.Object3D
  }

  // Built from parts in `models.ts` (#147), each inside the box `room.ts`
  // gives it, so the round picker's reasoning about boxes is still about what
  // is drawn.
  const pieces: Piece[] = []
  const outlines: THREE.LineSegments[] = []
  /** The object under the finger or mouse, if any. */
  let pointed: string | null = null
  /** Seconds left of every outline being shown at once. */
  let showAllLeft = 0
  for (const candidate of CANDIDATES) {
    const mesh = buildModel(candidate, 'main')
    const twin = buildModel(candidate, 'twin')
    // One outline for each copy, as a child, so it follows the copy's pose
    // and disappears with it (#176).
    for (const model of [mesh, twin]) {
      const outline = buildOutline(candidate)
      model.add(outline)
      outlines.push(outline)
    }
    room.add(mesh, twin)
    pieces.push({ candidate, mesh, twin })
  }

  // South-wall exit door: interactive target for declaring "nothing changed".
  const doorMesh = buildExitDoor()
  const doorOutline = buildDoorOutline()
  doorMesh.add(doorOutline)
  outlines.push(doorOutline)
  room.add(doorMesh)

  function pose(piece: Piece, p: Pose) {
    applyPose(piece.mesh, piece.twin, piece.candidate, p)
  }

  let stopped = false
  let rng: Rng = seeded(seed)
  let normalRounds = planNormalRounds(rng)
  let roundNo = 0
  let misses = 0
  let phase: Phase = 'study'
  let current: ActiveRound | null = null
  let settleLeft = SETTLE
  const player = createPlayer()
  let view: CameraView = 'first'
  const moveInput: MoveInput = { forward: 0, strafe: 0 }
  const used = new Set<string>()
  /** Seconds each candidate has spent on screen this run. */
  const onScreenFor = new Map<string, number>()
  const seenNow = () =>
    new Set([...onScreenFor].filter(([, t]) => t >= SEEN_TIME).map(([id]) => id))
  /** Where each candidate is now. Only `restart` puts the room back. */
  const poses = new Map<string, Pose>()
  const listeners: (() => void)[] = []
  const stepListeners: ((foot: 0 | 1) => void)[] = []
  const notify = () => listeners.forEach((fn) => fn())

  function activeObstacles(): Obstacle[] {
    const out: Obstacle[] = []
    for (const piece of pieces) {
      const p = poses.get(piece.candidate.id) ?? homePose(piece.candidate)
      out.push(...obstaclesFromPose(piece.candidate.id, p))
    }
    return out
  }

  function syncCamera() {
    const cam = cameraPoseFor(player, view)
    camera.position.set(cam.position.x, cam.position.y, cam.position.z)
    camera.rotation.set(cam.pitch, cam.yaw, 0)
    camera.updateMatrixWorld()
    playerRig.root.position.set(player.x, 0, player.z)
    playerRig.root.rotation.y = player.yaw
    playerRig.root.visible = cam.showPlayer
    animatePlayerRig(playerRig, player.stride, player.gait, player.pitch)
  }

  function resetRoom() {
    poses.clear()
    for (const piece of pieces) pose(piece, homePose(piece.candidate))
  }

  function beginRound() {
    current = null
    settleLeft = SETTLE
    phase = 'looking'
    notify()
  }

  /**
   * Counts how long each candidate has been on screen (#148), by the same
   * frustum the round picker uses, against the object itself rather than its
   * shadow: a shadow is not a look at the thing.
   */
  function watch(dt: number) {
    if (phase !== 'study' && phase !== 'looking') return
    const frustum = frustumOf(camera)
    for (const piece of pieces) {
      const id = piece.candidate.id
      const box = boundsOf(poses.get(id) ?? homePose(piece.candidate))
      if (!box.isEmpty() && frustum.intersectsBox(box)) onScreenFor.set(id, (onScreenFor.get(id) ?? 0) + dt)
    }
  }

  /**
   * Tries to arm this round's anomaly.
   *
   * Called every frame until it succeeds, because whether anything is eligible
   * depends on where the player is looking *now* — the room only changes
   * behind their back, so a player who stands perfectly still staring at the
   * one wall everything is against simply waits.
   */
  function tryArm(dt: number) {
    if (current || phase !== 'looking') return
    settleLeft -= dt
    if (settleLeft > 0) return
    const seen = seenNow()
    if (normalRounds.has(roundNo)) {
      // Wait until the player has studied at least one object so normal rounds
      // share the same cadence as anomaly rounds.
      if (seen.size === 0) return
      current = makeNormalRound()
      notify()
      return
    }
    const round = pickRound(camera, rng, {
      used,
      poses,
      seen,
      tier: tierForRound(roundNo),
      avoid: { x: player.x, z: player.z, radius: PLAYER_RADIUS },
    })
    if (!round) return
    current = round
    used.add(round.candidate.id)
    poses.set(round.candidate.id, round.pose)
    const piece = pieces.find((p) => p.candidate.id === round.candidate.id)
    if (piece) pose(piece, round.pose)
    notify()
  }

  const raycaster = new THREE.Raycaster()
  raycaster.far = 60
  const point = new THREE.Vector2()

  const game: AnomalyGame = {
    stage,
    round: () => roundNo,
    misses: () => misses,
    phase: () => phase,
    look: () => ({ yaw: camera.rotation.y, pitch: camera.rotation.x, roll: camera.rotation.z }),
    turn(dYaw, dPitch) {
      turnPlayer(player, dYaw, dPitch)
      syncCamera()
    },
    probe(nx, ny) {
      // #114 asks for the tap point itself rather than a fixed reticle: with
      // no d-pad there is no reason to make the player line something up
      // before they can name it.
      point.set(nx * 2 - 1, -(ny * 2 - 1))
      raycaster.setFromCamera(point, camera)
      const hits = raycaster.intersectObjects(room.children, true)
      // The shell is not an answer. Flagging a wall is neither right nor
      // wrong — it is a missed tap, and charging a life for it would make
      // looking around feel dangerous.
      return resolveHit(hits, shellIds, null)
    },
    flag(nx, ny) {
      if (phase !== 'looking' || !current) return null
      const id = game.probe(nx, ny)
      if (!id) return null
      const correct = id === current.targetId
      if (correct) {
        phase = roundNo + 1 >= ROUNDS ? 'won' : 'right'
        roundNo++
      } else {
        misses++
        phase = misses >= MISSES ? 'over' : 'wrong'
      }
      notify()
      return { id, correct }
    },
    anomaly: () =>
      current
        ? {
            id: current.targetId,
            label: current.label,
            kind: current.kind === 'normal' ? 'none' : current.mutation.kind,
            summary: current.summary,
            tier: current.tier,
          }
        : null,
    armed: () => current !== null,
    scheduleNormalForQA(roundIndex) {
      normalRounds.add(roundIndex)
    },
    point(nx, ny) {
      const id = nx === null || ny === null ? null : game.probe(nx, ny)
      const changed = id !== pointed
      pointed = id
      if (changed) notify()
      return game.pointedLabel()
    },
    pointed: () => pointed,
    pointedLabel: () => {
      if (!pointed) return null
      if (pointed === DOOR_ID) return 'Exit door — nothing changed'
      return pieces.find((p) => p.candidate.id === pointed)?.candidate.label ?? null
    },
    showSelectable() {
      showAllLeft = SHOW_ALL_TIME
    },
    outlined: () => outlines.filter((o) => o.visible && o.parent?.visible).length,
    seen: () => [...seenNow()],
    view: () => view,
    setView(next) {
      if (next === view) return
      view = next
      syncCamera()
      notify()
    },
    toggleView() {
      const next: CameraView = view === 'first' ? 'third' : 'first'
      game.setView(next)
      return next
    },
    setMove(forward, strafe) {
      moveInput.forward = Math.max(-1, Math.min(1, forward))
      moveInput.strafe = Math.max(-1, Math.min(1, strafe))
    },
    position: () => ({ x: player.x, y: 0, z: player.z }),
    cameraPosition: () => ({ x: camera.position.x, y: camera.position.y, z: camera.position.z }),
    playerVisible: () => playerRig.root.visible,
    motionSample: () => ({ bobY: player.bobY, distance: player.distance }),
    onStep(fn) {
      stepListeners.push(fn)
    },
    ready() {
      if (phase !== 'study') return
      beginRound()
    },
    next() {
      // A wrong flag does not hand out a fresh anomaly. It costs a guess and
      // puts the player back in the same room looking for the same thing,
      // which is what makes a guess worth thinking about — the first version
      // started a new round on a miss, so guessing wildly was very nearly
      // free.
      if (phase === 'wrong') {
        phase = 'looking'
        notify()
        return
      }
      if (phase !== 'right') return
      beginRound()
    },
    restart() {
      rng = seeded(Date.now())
      normalRounds = planNormalRounds(rng)
      roundNo = 0
      misses = 0
      used.clear()
      // A new run is a new room to learn: everything goes home, nothing is
      // seen yet, and it opens on the study phase again. Done here, at a run's
      // boundary, where there is nothing yet to find — and it is what the
      // comment on `poses` always claimed restart did, while the last run's
      // eight changes carried silently into the next.
      resetRoom()
      resetPlayer(player)
      moveInput.forward = 0
      moveInput.strafe = 0
      syncCamera()
      onScreenFor.clear()
      current = null
      phase = 'study'
      notify()
    },
    onChange(fn) {
      listeners.push(fn)
    },
    dispose() {
      stopped = true
      stage.dispose()
    },
  }

  let last = performance.now()
  function frame(now: number) {
    if (stopped) return
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    const choosing = phase === 'study' || phase === 'looking'
    if (choosing) {
      const step = stepPlayer(player, moveInput, dt, activeObstacles(), {
        reducedMotion: prefersReducedMotion(),
      })
      if (step.stepped) stepListeners.forEach((fn) => fn(step.foot))
    } else {
      player.vx = 0
      player.vz = 0
      player.gait = 0
      player.bobX = 0
      player.bobY = 0
    }
    syncCamera()
    watch(dt)
    tryArm(dt)
    // Outlines: full on the object pointed at, fainter and fading on the rest
    // while they are all being shown. Only while a tap would mean something.
    showAllLeft = Math.max(0, showAllLeft - dt)
    const all = choosing ? Math.min(1, showAllLeft / 0.5) * 0.7 : 0
    for (const outline of outlines) {
      const strength = choosing && outline.name === pointed ? 1 : all
      ;(outline.material as THREE.LineBasicMaterial).opacity = strength
      outline.visible = strength > 0.01
    }
    stage.render(scene, camera)
    requestAnimationFrame(frame)
  }

  resetRoom()
  syncCamera()
  requestAnimationFrame(frame)
  return game
}
