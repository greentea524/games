// Tube Runner's course, in track space (#111, #189).
//
// The player is three numbers: distance `s` along the deck, lateral offset
// `x` from its centre, and height `y` above it. Nothing here knows about
// three.js, the camera or the tunnel — `game.ts` maps `s` to a place in the
// world and builds everything from it. That split is DESIGN.md's whole
// argument: the deck bends, and none of that curvature reaches a rule; the
// rules only ever see `s`, `x` and `y`.
//
// The old ring game's rules and their check are deleted (milestone 4); the
// course bounds in DESIGN.md replace them. The jump arrived in milestone 2,
// the bend gate in milestone 3, the slide and its arches in milestone 4, the
// pit, the barrel and the escalating obstacle mix in milestone 5, and the fork
// in milestone 6.

/**
 * Half the deck's width.
 *
 * The deck is a flat ribbon whose edges meet the tube wall: with the tube at
 * 2.2 and this at 1.8, the wall stands 0.94 above the deck at its edges and
 * the lower 55 degrees of the tunnel become the course's kerbs.
 */
export const DECK_HALF = 1.8

/** Distance between lane centres. Three lanes, so the deck is 3.6 wide. */
export const LANE_WIDTH = 1.2

/**
 * How fast the player moves across the deck, in units per second.
 *
 * A lane takes 0.267 s. This is the number DESIGN.md's lane bound is derived
 * from: a visual ease is allowed, but the *logical* `x` moves at exactly this
 * rate, so the generator is never told about a speed the player does not get.
 */
export const LANE_RATE = 4.5

/**
 * How close the runner's centre may come to the deck's edge.
 *
 * The body is about half a unit wide; stopping at the edge itself would hang
 * it over the kerb and into the wall.
 */
export const EDGE_MARGIN = 0.25

/** The body's depth into the deck; every obstacle's reach includes it. */
export const RUNNER_DEPTH = 0.2

/**
 * The old ring game's speed curve, keyed on distance instead of ring count.
 *
 * It was 7 u/s plus 0.22 a ring, capped at 14: a ramp of 7 over 32 rings of
 * 6 units, so 192 units to the cap. Keying the same ramp on `s` keeps the
 * pacing the game already had while the repurpose decides what replaces it.
 * Later milestones escalate by unlocking hazards, not only by speed.
 */
const SPEED_BASE = 7
const SPEED_GAIN = 7
const RAMP_DISTANCE = 192
export const SPEED_CAP = SPEED_BASE + SPEED_GAIN

export function speedAt(distance: number): number {
  const d = Math.min(Math.max(distance, 0), RAMP_DISTANCE)
  return SPEED_BASE + (d / RAMP_DISTANCE) * SPEED_GAIN
}

/**
 * Seconds a run takes to reach `distance`, under the ramp above.
 *
 * The integral of `1 / speedAt`. Whether a first hazard comes early enough to
 * be read is a matter of *when* it arrives, not how far out it sits: 12 u is
 * 1.66 s and 15 u is 2.06 s, which a distance alone cannot say.
 */
export function timeToDistance(distance: number): number {
  const d = Math.max(distance, 0)
  const ramp = (RAMP_DISTANCE / SPEED_GAIN) * Math.log1p(Math.min(d, RAMP_DISTANCE) / RAMP_DISTANCE)
  return d <= RAMP_DISTANCE ? ramp : ramp + (d - RAMP_DISTANCE) / SPEED_CAP
}

// ------------------------------------------------------------------- jump

/**
 * How hard the jump pulls back down, and how fast it leaves the deck.
 *
 * DESIGN.md derives both from the clearance bound: 7 u/s of take-off under 30
 * u/s^2 reaches 0.82 u and is airborne for 0.467 s. A jump's height is
 * evaluated from its own clock, not integrated frame by frame, so the parabola
 * is the same at 240 Hz and at 12 Hz.
 */
export const GRAVITY = 30
export const JUMP_V0 = 7

/** How long a jump is off the deck, apex to landing. */
export const AIR_TIME = (2 * JUMP_V0) / GRAVITY

// ------------------------------------------------------------------- path

/**
 * The radius every bend is drawn at.
 *
 * 45 degrees of arc is 12.6 u, 0.9 s at the cap. A tighter bend would hide
 * more of the course behind its outside wall, which is the one thing the
 * look must not do to the gate (DESIGN.md bound 4).
 */
export const BEND_RADIUS = 16

/** How far into a bend its gate walls the outside lane. */
export const BEND_GATE_LENGTH = 3

/** Turn-around time, kept out of every bound (DESIGN.md). */
export const REACTION = 0.25

/** Seconds a lane change takes at the rate the player actually gets. */
export const LANE_TIME = LANE_WIDTH / LANE_RATE

/** Three lanes, and the middle is a lane of its own. */
export type Lane = -1 | 0 | 1

export type BendSide = -1 | 1

/**
 * One chunk of the course: a straight, or an arc at `BEND_RADIUS`.
 *
 * `start` is the chunk's `s` within its period, not an absolute distance, so
 * the same eight specs describe every repetition of the course.
 */
export interface ChunkSpec {
  kind: 'straight' | 'bend'
  /** Arc length along the centreline. */
  length: number
  /** -1 for a left bend, +1 for a right, 0 on a straight. */
  side: BendSide | 0
  /** The arc's angle in radians; 0 on a straight. */
  angle: number
  /** The chunk's `s` from the start of its period. */
  start: number
  /** The lane the bend's gate walls: the outside one; 0 on a straight. */
  outside: Lane | 0
}

export interface BendSpec extends ChunkSpec {
  kind: 'bend'
  side: BendSide
  outside: Lane
}

/**
 * The course's period.
 *
 * The straights are long enough for a hurdle to sit a beat clear of the gates
 * either side of it at the cap: 11.2 u of approach, the body, and 11.2 u out.
 * A 26 u straight is the shortest that fits (11.6 u before its hurdle and
 * 14.3 after), and the turns cancel — 30 left, 30 right, 45 right, 45 left —
 * so the next period begins at the same heading.
 */
interface LayoutSource {
  kind: 'straight' | 'bend'
  length?: number
  side?: BendSide
  degrees?: number
}

const OPENING_SOURCE: readonly LayoutSource[] = [
  { kind: 'straight', length: 30 },
  { kind: 'bend', side: -1, degrees: 30 },
  { kind: 'straight', length: 26 },
  { kind: 'bend', side: 1, degrees: 30 },
  { kind: 'straight', length: 30 },
  { kind: 'bend', side: 1, degrees: 45 },
  { kind: 'straight', length: 26 },
  { kind: 'bend', side: -1, degrees: 45 },
]

/**
 * The alternate track: a different rhythm, not a mirror.
 *
 * It opens with a 45 degree left sweep after 30 u, then runs both of its 26 u
 * straights before a last 30 u one. The opening instead alternates 30 and 26
 * and builds from two 30 degree bends to two 45s, so this front-loads the
 * sharp turns without mirroring them.
 *
 * The opening straight is as long as the opening track's for a reason: a first
 * hurdle two seconds in sits 15 u out, which leaves 15 u to a gate at 30. At
 * 26 u the two were 0.82 s apart, the tightest pair on the track.
 *
 * The turns cancel and the period is the same length.
 */
const ALT_SOURCE: readonly LayoutSource[] = [
  { kind: 'straight', length: 30 },
  { kind: 'bend', side: -1, degrees: 45 },
  { kind: 'straight', length: 26 },
  { kind: 'bend', side: 1, degrees: 30 },
  { kind: 'straight', length: 26 },
  { kind: 'bend', side: 1, degrees: 45 },
  { kind: 'straight', length: 30 },
  { kind: 'bend', side: -1, degrees: 30 },
]

function buildLayout(source: readonly LayoutSource[]): ChunkSpec[] {
  let start = 0
  return source.map((raw) => {
    const angle = ((raw.degrees ?? 0) * Math.PI) / 180
    const length = raw.kind === 'straight' ? (raw.length ?? 0) : angle * BEND_RADIUS
    const side: BendSide | 0 = raw.kind === 'bend' ? (raw.side ?? 1) : 0
    const spec: ChunkSpec = {
      kind: raw.kind,
      length,
      side,
      angle,
      start,
      outside: raw.kind === 'bend' ? ((side === -1 ? 1 : -1) as Lane) : 0,
    }
    start += length
    return spec
  })
}

/** A named layout that a course can walk. */
export interface Track {
  layout: readonly ChunkSpec[]
  /** One obstacle slot per straight, as `s` within the period. */
  obstacleOffsets: readonly number[]
}

/** The course the game shipped with; the default everywhere. */
export const OPENING: Track = {
  layout: buildLayout(OPENING_SOURCE),
  obstacleOffsets: [16, 50, 86, 127],
}

/** The alternate dev track, reachable with `?track=alt` in development. */
export const ALT: Track = {
  layout: buildLayout(ALT_SOURCE),
  obstacleOffsets: [15, 56, 90, 132],
}

/** The opening track's layout, kept as the module-level default. */
export const LAYOUT: readonly ChunkSpec[] = OPENING.layout

/** The period's length, in units of `s`. */
export const PERIOD = LAYOUT.reduce((sum, chunk) => sum + chunk.length, 0)

/** The four bends, in the order a run meets them. */
export const BENDS: readonly BendSpec[] = LAYOUT.filter((chunk): chunk is BendSpec => chunk.kind === 'bend')

/**
 * Where on the deck a point `s` is, and which way it faces.
 *
 * `x`/`z` are the world ground plane, `heading` is three.js's rotation about
 * Y: forward is `(-sin h, -cos h)` and the deck's screen-right is
 * `(cos h, -sin h)`. The walk integrates a whole period from its start; the
 * period's own displacement is added once per repetition, which is why the
 * course can be asked for an `s` in the thousands without stepping to it.
 */
export interface Pose {
  x: number
  z: number
  heading: number
}

function walk(layout: readonly ChunkSpec[], rem: number): Pose {
  let x = 0
  let z = 0
  let heading = 0
  let left = rem
  for (const chunk of layout) {
    const u = Math.min(Math.max(left, 0), chunk.length)
    if (u > 0) {
      if (chunk.kind === 'straight') {
        x += -Math.sin(heading) * u
        z += -Math.cos(heading) * u
      } else {
        const phi = u / BEND_RADIUS
        // The arc's end, in the chunk's own frame: lateral offset and ahead.
        const lateral = chunk.side * BEND_RADIUS * (1 - Math.cos(phi))
        const ahead = BEND_RADIUS * Math.sin(phi)
        x += Math.cos(heading) * lateral - Math.sin(heading) * ahead
        z += -Math.sin(heading) * lateral - Math.cos(heading) * ahead
        // A right-hand bend turns the heading negative; a left one positive.
        heading += -chunk.side * phi
      }
    }
    left -= u
    if (left <= 1e-9) break
  }
  return { x, z, heading }
}


/** A chunk placed at an absolute `s`: the spec, the cycle and its start. */
export interface ChunkRef {
  /** A global chunk index; the layout repeats every `LAYOUT.length`. */
  index: number
  cycle: number
  spec: ChunkSpec
  start: number
}


/**
 * Whether `lane` is the lane a bend's gate walls off.
 *
 * The gate is not a jump and not a slide: it is the outside of the bend, for
 * the first three units, so the inside two lanes are the answer. The middle
 * lane is one of those, which is why a player who never steers survives a
 * bend they did not read.
 */
export function gateBlocks(spec: ChunkSpec, lane: Lane): boolean {
  return spec.kind === 'bend' && lane === spec.outside
}

/** Whether the runner is inside a bend's gate, in the lane it walls. */
export function hitsGate(player: Player): boolean {
  return OPENING_COURSE.hitsGate(player)
}

// ------------------------------------------------------------------- fork
//
// Milestone 6: one bend per period is a fork. The middle lane is a gap for
// the whole bend, so the deck splits into the two outer branches. The outside
// branch is open; the inside branch dead-ends at a wall just before the exit.
// The entry is the bend's start, so the demand is the gate's old slot and
// bound 2 is unchanged. The wall is a consequence inside the wrong branch,
// not a second demand on the right one, and the next obstacle is a beat past
// the exit (bound 6).

/**
 * How deep the dead branch's wall is, in `s`.
 *
 * The runner's body is 0.2 u, so the wall is under it for `(0.6 + 0.2) / v`:
 * 0.114 s at the opening speed and 0.057 s at the cap. The wall is a lane
 * rule like the gate's, so only the branch matters; `y` does not.
 */
export const FORK_WALL_DEPTH = 0.6
/** Half the span over which the wall and the runner overlap in `s`. */
export const FORK_WALL_REACH = (FORK_WALL_DEPTH + RUNNER_DEPTH) / 2
/** How far before the bend's exit the wall's centre stands. */
export const FORK_WALL_INSET = 0.6

/** The two branches and the wall of one fork. */
export interface Fork {
  /** The bend's global chunk. */
  bend: ChunkRef
  /** The bend's entry, and the fork's one demand. */
  entry: number
  /** The bend's exit, where the open branch rejoins the full deck. */
  exit: number
  /** The dead branch's wall, and where a player in it is stopped. */
  wall: number
  /** The branch the player must take: the bend's outside lane. */
  open: Lane
  /** The branch that dead-ends: the bend's inside lane. */
  closed: Lane
}

/**
 * Which bend a period forks, or -1 for the tutorial period.
 *
 * Period 0 keeps all four gates, so the gate is learned before the fork asks
 * the player to read one. From period 1 the four bends take turns, so every
 * period after the first has a fork and all four variants are met in four.
 */
export function forkBendIndex(cycle: number): number {
  return cycle < 1 ? -1 : (cycle - 1) % BENDS.length
}

/** The fork on a chunk, or null if the chunk is not a bend the period forks. */
export function forkAt(ref: ChunkRef): Fork | null {
  return OPENING_COURSE.forkAt(ref)
}

/**
 * The fork's two ways to end a run: the middle gap, or the dead branch's wall.
 *
 * The middle lane is the gap for the whole bend. The outside branch is open;
 * the inside one is safe until the wall, which is what makes the choice a
 * branch rather than an immediate gate: a player who takes it can see the
 * wall ahead and cannot cross the gap to leave. `fork` is an optional
 * argument so the check can stage the wall-less control.
 */
export type ForkHit = 'fork' | 'gap'

export function hitsFork(player: Player, fork?: Fork | null): ForkHit | null {
  return OPENING_COURSE.hitsFork(player, fork)
}

// ----------------------------------------------------------------- hurdle

/**
 * The one hazard of milestone 2: a low bar you clear by jumping.
 *
 * Its height is what the feet must beat, and its depth (plus the runner's) is
 * how long the body is over it. Those two numbers are the whole collision;
 * `clearanceWindow` is the bound derived from them.
 */
export const HURDLE_HEIGHT = 0.35
export const HURDLE_DEPTH = 0.6

/** Half the span over which the hurdle and the runner overlap in `s`. */
export const HURDLE_REACH = (HURDLE_DEPTH + RUNNER_DEPTH) / 2

/**
 * The window of take-off times that clears a hurdle at `speed`.
 *
 * The feet are above `HURDLE_HEIGHT` for `(2/g) sqrt(v0^2 - 2 g h)` seconds,
 * and the hurdle is under the runner for `(HURDLE_DEPTH + RUNNER_DEPTH) / v`.
 * The difference is how long a player has to choose the moment — 239 ms at
 * the opening speed and 296 ms at the cap. `takeoffSpeed` exists so the test
 * can run the bound's own counter-example through the same function.
 */
export function airborneAbove(height: number, takeoffSpeed = JUMP_V0): number {
  const reach = takeoffSpeed * takeoffSpeed - 2 * GRAVITY * height
  if (reach <= 0) return 0
  return (2 / GRAVITY) * Math.sqrt(reach)
}

export function clearanceWindow(speed: number, takeoffSpeed = JUMP_V0): number {
  if (speed <= 0) return -Infinity
  return airborneAbove(HURDLE_HEIGHT, takeoffSpeed) - (HURDLE_DEPTH + RUNNER_DEPTH) / speed
}

/**
 * The least time the course leaves between one demand and the next.
 *
 * DESIGN.md bound 2: one demand per beat, and a beat has to fit the longest
 * recovery — airtime plus reaction. The spacing can be a distance, provided
 * it is at least this many seconds at the cap.
 */
export const BEAT = 0.8

/**
 * How long a run may go before its first hazard arrives.
 *
 * `BEAT` bounds the gap between one demand and the next; it says nothing about
 * the start, where the speed is still climbing. The opening's first hurdle is
 * 16 u out, 2.19 s in. The alternate's was 12 u, 1.66 s: a beat clear of its
 * gate, past every placement and gap check, and still too soon to read.
 */
export const FIRST_HAZARD_LEAD = 2

/** Whether the runner, standing at `y`, is inside the hurdle's reach. */
export function hitsHurdle(player: Player, hurdleS: number): boolean {
  return Math.abs(player.s - hurdleS) < HURDLE_REACH && player.y < HURDLE_HEIGHT
}

// ------------------------------------------------------------------- arch

/**
 * The arch: a lintel over the whole deck that the runner has to get under.
 *
 * The body stands 0.5 u and the slide halves it to 0.25; the beam's underside
 * is at 0.4, so standing and jumping both hit it and only the slide fits
 * under. DESIGN.md bound 5: the beam is 0.6 deep, so it is overhead for 0.114 s
 * at the opening speed, and the low body lasts 0.35 s of the 0.45 s slide
 * (the first 0.1 s is the duck). The take-off window is the difference, 0.236 s
 * at 7 u/s and 0.293 s at the cap.
 *
 * A jump cannot answer it: the apex is 0.817 u, so the body's top is still
 * 1.3 u, inside a beam that runs up to 1.1. Jumping into the beam is a hit,
 * which is what keeps the two verbs from being interchangeable.
 */
export const BODY_HEIGHT = 0.5
export const SLIDE_HEIGHT = 0.25
export const SLIDE_DUCK = 0.1
export const SLIDE_TIME = 0.45
export const ARCH_DEPTH = 0.6
export const ARCH_CLEARANCE = 0.4
/** Half the span over which the arch and the runner overlap in `s`. */
export const ARCH_REACH = (ARCH_DEPTH + RUNNER_DEPTH) / 2

/** The body's height above its feet: standing, or low once the duck is done. */
export function bodyHeight(player: Player): number {
  return player.slideTime >= SLIDE_DUCK ? SLIDE_HEIGHT : BODY_HEIGHT
}

/**
 * The window of slide-start times that clears an arch at `speed`.
 *
 * The low body lasts `slideTime - SLIDE_DUCK`, and the arch is under it for
 * `(ARCH_DEPTH + RUNNER_DEPTH) / speed`. `slideTime` is a parameter so the
 * test can run DESIGN.md's counter-example through the same function.
 */
export function slideWindow(speed: number, slideTime = SLIDE_TIME): number {
  if (speed <= 0) return -Infinity
  return slideTime - SLIDE_DUCK - (ARCH_DEPTH + RUNNER_DEPTH) / speed
}

/** Whether the runner's body, at its height, is inside the arch's reach. */
export function hitsArch(player: Player, archS: number): boolean {
  if (Math.abs(player.s - archS) >= ARCH_REACH) return false
  return player.y + bodyHeight(player) > ARCH_CLEARANCE
}

// -------------------------------------------------------------------- pit

/**
 * A gap in the deck, answered by the jump.
 *
 * It is 1.2 u deep — twice the hurdle — so the take-off window is
 * `AIR_TIME - (PIT_DEPTH + RUNNER_DEPTH) / speed`: 267 ms at the opening
 * speed and 367 ms at the cap. Any positive height clears it; landing inside
 * is the hit, which is why `hitsPit` tests the deck rather than a height.
 */
export const PIT_DEPTH = 1.2
/** Half the span over which the pit and the runner overlap in `s`. */
export const PIT_REACH = (PIT_DEPTH + RUNNER_DEPTH) / 2

/** The window of take-off times that clears a pit at `speed`. */
export function pitWindow(speed: number, pitDepth = PIT_DEPTH): number {
  if (speed <= 0) return -Infinity
  return AIR_TIME - (pitDepth + RUNNER_DEPTH) / speed
}

/** Whether the runner is over the pit with their feet on the deck. */
export function hitsPit(player: Player, pitS: number): boolean {
  return Math.abs(player.s - pitS) < PIT_REACH && player.y <= 0
}

// ----------------------------------------------------------------- barrel

/**
 * A barrel in one lane, answered by leaving it.
 *
 * It stands taller than a jump can carry the body: the apex 0.82 plus the
 * 0.5 u body is 1.32, under the barrel's 1.4. So neither jump nor slide is an
 * answer, and the collision ignores `y` on purpose. The body is a lane, as
 * the gate is, so a mid-move runner is judged by the lane their centre has
 * reached.
 */
export const BARREL_HEIGHT = 1.4
export const BARREL_DEPTH = 0.6
export const BARREL_RADIUS = 0.42
/** Half the span over which the barrel and the runner overlap in `s`. */
export const BARREL_REACH = (BARREL_DEPTH + RUNNER_DEPTH) / 2

/** Whether the runner is in the barrel's lane at its reach. */
export function hitsBarrel(player: Player, barrelS: number, lane: Lane): boolean {
  return Math.abs(player.s - barrelS) < BARREL_REACH && player.lane === lane
}

// -------------------------------------------------------------- obstacles
//
// Milestone 5's mix: the hurdle and the arch, plus a pit to jump and a barrel
// to go round. Each period still holds four obstacle slots, one in each
// straight, so no obstacle is closer than a beat to the next demand
// (DESIGN.md bound 2). What changes with distance is *which* obstacles fill
// them.

export type ObstacleKind = 'hurdle' | 'arch' | 'pit' | 'barrel'

/**
 * The four obstacle slots in one period, as `s` from the period's start.
 *
 * One per straight, in the same places milestone 4 put its two hurdles and
 * two arches: 16 u into the opening straight, 11.6 u into the next, and so
 * on. Every gap between an obstacle and the bend gate after it is at least
 * 14 u, a beat at the 14 u/s cap.
 */
const OBSTACLE_OFFSETS = OPENING.obstacleOffsets

export const OBSTACLES_PER_PERIOD = OBSTACLE_OFFSETS.length

/** The `s` of the first obstacle of the run. */
export const OBSTACLE_FIRST = OBSTACLE_OFFSETS[0]

/**
 * What fills the four slots, by period.
 *
 * The first period is the tutorial milestone 4 built: two hurdles to learn
 * the jump, an arch to learn the slide, and at 127 the first barrel — the
 * course's first demand answered by *leaving* a lane. From the second period
 * the pit joins, and the pit and the barrel trade places each period, so the
 * four obstacle kinds are not in the same order twice.
 *
 * The old game stopped teaching anything at 192 u (its 32nd ring) and then
 * repeated one four-second loop for ever. This table is what takes over
 * there: the speed is capped, but the hazard mix is not.
 */
const MIXES: readonly (readonly ObstacleKind[])[] = [
  ['hurdle', 'hurdle', 'arch', 'barrel'],
  ['pit', 'hurdle', 'arch', 'barrel'],
  ['barrel', 'pit', 'arch', 'hurdle'],
  ['pit', 'barrel', 'arch', 'hurdle'],
]

/**
 * Which lane a barrel blocks, by period.
 *
 * Rotating matters: a barrel in the middle asks the player who never steers
 * to pick a side, and one in an outer lane asks anyone already there to move.
 * The first barrel is in the middle, so the first one is felt.
 */
const BARREL_LANES: readonly Lane[] = [0, -1, 1]

export interface Obstacle {
  /** A global index; the layout repeats every period. */
  index: number
  /** Absolute `s`. */
  s: number
  kind: ObstacleKind
  /** The lane a barrel blocks; 0 for the obstacles that span the deck. */
  lane: Lane
}

function mixFor(cycle: number): readonly ObstacleKind[] {
  if (cycle <= 0) return MIXES[0]
  return MIXES[1 + ((cycle - 1) % (MIXES.length - 1))]
}

function barrelLane(cycle: number): Lane {
  const n = BARREL_LANES.length
  return BARREL_LANES[((cycle % n) + n) % n]
}

/** The obstacle at a global index, including indices before the start. */
export function obstacleAt(index: number): Obstacle {
  return OPENING_COURSE.obstacleAt(index)
}

/**
 * The first obstacle index still at or ahead of `s - behind`.
 *
 * The presentation pools a few obstacle meshes and reassigns them by index;
 * this keeps the oldest one out of the picture instead of popping in front of
 * the camera. It is also how a check walks the schedule.
 */
export function firstObstacleIndex(s: number, behind = 0): number {
  return OPENING_COURSE.firstObstacleIndex(s, behind)
}

/** Whether the runner has hit `obstacle`, whatever kind it is. */
export function hitsObstacle(player: Player, obstacle: Obstacle): boolean {
  switch (obstacle.kind) {
    case 'hurdle':
      return hitsHurdle(player, obstacle.s)
    case 'arch':
      return hitsArch(player, obstacle.s)
    case 'pit':
      return hitsPit(player, obstacle.s)
    case 'barrel':
      return hitsBarrel(player, obstacle.s, obstacle.lane)
  }
}

// ----------------------------------------------------------------- course
//
// A `Track` is only a layout. `createCourse` binds the walk and the schedule
// to it once, so a game can hand the rules a different shape without any of
// them knowing which track they are on. The module-level exports below are
// the opening track's, so the tests, the thumbnail and the title screen keep
// the course they always had.

/** Everything a game needs to walk one track. */
export interface Course {
  readonly layout: readonly ChunkSpec[]
  readonly period: number
  readonly bends: readonly BendSpec[]
  poseAt(s: number): Pose
  chunkAt(s: number): ChunkRef
  chunkFrom(index: number): ChunkRef
  forkAt(ref: ChunkRef): Fork | null
  hitsGate(player: Player): boolean
  hitsFork(player: Player, fork?: Fork | null): ForkHit | null
  obstacleAt(index: number): Obstacle
  firstObstacleIndex(s: number, behind?: number): number
}

/** Binds the path and the obstacle schedule to one track's layout. */
export function createCourse(track: Track): Course {
  const { layout } = track
  const period = layout.reduce((sum, chunk) => sum + chunk.length, 0)
  const bends = layout.filter((chunk): chunk is BendSpec => chunk.kind === 'bend')
  // The turns cancel, so the period ends at heading 0 and the next one is this
  // displacement from it, not a rotation.
  const periodOffset = walk(layout, period)

  function poseAt(s: number): Pose {
    const cycle = Math.floor(s / period)
    const pose = walk(layout, s - cycle * period)
    return {
      x: pose.x + cycle * periodOffset.x,
      z: pose.z + cycle * periodOffset.z,
      heading: pose.heading,
    }
  }

  /** The chunk at a global index, including indices before the start. */
  function chunkFrom(index: number): ChunkRef {
    const cycle = Math.floor(index / layout.length)
    const i = index - cycle * layout.length
    const spec = layout[i]
    return { index, cycle, spec, start: cycle * period + spec.start }
  }

  /** The chunk a distance `s` is inside. */
  function chunkAt(s: number): ChunkRef {
    const cycle = Math.floor(s / period)
    let rem = s - cycle * period
    let i = 0
    while (i < layout.length - 1 && rem >= layout[i].length) {
      rem -= layout[i].length
      i++
    }
    return chunkFrom(cycle * layout.length + i)
  }

  function forkAt(ref: ChunkRef): Fork | null {
    if (ref.spec.kind !== 'bend') return null
    const bendIndex = bends.findIndex((bend) => bend.start === ref.spec.start)
    const forkIndex = ref.cycle < 1 ? -1 : (ref.cycle - 1) % bends.length
    if (bendIndex < 0 || bendIndex !== forkIndex) return null
    const bend = bends[bendIndex]
    return {
      bend: ref,
      entry: ref.start,
      exit: ref.start + bend.length,
      wall: ref.start + bend.length - FORK_WALL_INSET,
      open: bend.outside,
      closed: (-bend.outside) as Lane,
    }
  }

  function hitsGate(player: Player): boolean {
    const ref = chunkAt(player.s)
    if (ref.spec.kind !== 'bend') return false
    // A fork replaces the gate with a choice between two branches; the outside
    // lane is open past it, so there is no wall at the entry to hit.
    if (forkAt(ref)) return false
    if (player.s - ref.start >= BEND_GATE_LENGTH) return false
    return player.lane === ref.spec.outside
  }

  function hitsFork(
    player: Player,
    fork: Fork | null = forkAt(chunkAt(player.s)),
  ): ForkHit | null {
    if (!fork || player.s < fork.entry || player.s > fork.exit) return null
    if (player.lane === 0) return 'gap'
    if (player.lane === fork.closed && player.s >= fork.wall - FORK_WALL_REACH) return 'fork'
    return null
  }

  const offsets = track.obstacleOffsets
  const obstaclesPerPeriod = offsets.length

  function obstacleAt(index: number): Obstacle {
    const cycle = Math.floor(index / obstaclesPerPeriod)
    const slot = index - cycle * obstaclesPerPeriod
    const kind = mixFor(cycle)[slot]
    return {
      index,
      s: cycle * period + offsets[slot],
      kind,
      lane: kind === 'barrel' ? barrelLane(cycle) : 0,
    }
  }

  function firstObstacleIndex(s: number, behind = 0): number {
    let index = Math.max(0, Math.floor((s - behind) / period) * obstaclesPerPeriod)
    while (obstacleAt(index).s < s - behind) index++
    return index
  }

  return {
    layout,
    period,
    bends,
    poseAt,
    chunkAt,
    chunkFrom,
    forkAt,
    hitsGate,
    hitsFork,
    obstacleAt,
    firstObstacleIndex,
  }
}

const OPENING_COURSE = createCourse(OPENING)

/** The opening track's pose. */
export function poseAt(s: number): Pose {
  return OPENING_COURSE.poseAt(s)
}

/** The opening track's chunk at a global index. */
export function chunkFrom(index: number): ChunkRef {
  return OPENING_COURSE.chunkFrom(index)
}

/** The opening track's chunk at a distance `s`. */
export function chunkAt(s: number): ChunkRef {
  return OPENING_COURSE.chunkAt(s)
}

// ------------------------------------------------------------------ player

export interface Player {
  /** Distance down the deck. */
  s: number
  /** Lateral offset from the deck's centre. Positive is screen right. */
  x: number
  /** Height above the deck: zero on the ground, the jump's parabola in the air. */
  y: number
  /** The lane `x` is nearest, kept up to date by `stepPlayer`. */
  lane: Lane
  /** The lane the player has asked for; `x` eases toward its centre. */
  goal: Lane
  /** Seconds since the slide started, or -1 while standing. */
  slideTime: number
  /** Seconds since take-off; 0 while on the deck. */
  airTime: number
  /** True from take-off until the parabola lands. */
  airborne: boolean
}

export function createPlayer(): Player {
  return { s: 0, x: 0, y: 0, lane: 0, goal: 0, slideTime: -1, airTime: 0, airborne: false }
}

/**
 * Asks for one lane to the left or right.
 *
 * A tap moves the request; `x` follows at LANE_RATE, so the lane-arrival time
 * the generator is built on is the time the player actually gets. The outer
 * lanes are the ends: a tap outward from lane 1 is ignored rather than taking
 * the runner to the kerb, which is not a lane the course ever asks about.
 */
export function requestLane(player: Player, direction: -1 | 1): void {
  const next = player.goal + direction
  player.goal = (next < 0 ? -1 : next > 0 ? 1 : 0) as Lane
}

/** Which lane a lateral offset sits in. The boundary is halfway between. */
export function laneAt(x: number): Lane {
  const lane = Math.round(x / LANE_WIDTH)
  return lane < 0 ? -1 : lane > 0 ? 1 : 0
}

/** Keeps the runner's centre on the deck. */
export function clampToDeck(x: number): number {
  const limit = DECK_HALF - EDGE_MARGIN
  return Math.min(Math.max(x, -limit), limit)
}

/**
 * Advances the player one frame.
 *
 * `x` moves toward the lane `goal` at LANE_RATE itself rather than easing
 * into it, so the lane bound in DESIGN.md is the rate the player actually
 * achieves. The lane is re-read from `x` after the move: a gate is hit by the
 * body that is drawn, not by the lane that was asked for.
 *
 * `jump` and `slide` are one-frame requests from the input. A jump only takes
 * off from the deck (holding it through a jump does not double-jump), and its
 * height is sampled from the parabola so a long frame cannot flatten the arc.
 * A slide starts on the deck, stands the runner up to jump, and does nothing
 * while one is already running.
 */
export function stepPlayer(
  player: Player,
  speed: number,
  dt: number,
  jump = false,
  slide = false,
): void {
  if (jump && !player.airborne) {
    player.airborne = true
    player.airTime = 0
    player.y = 0
    // Standing up is part of the jump: a slide does not carry into the air.
    player.slideTime = -1
  }
  if (slide && !player.airborne && player.slideTime < 0) player.slideTime = 0

  player.s += speed * dt

  const target = player.goal * LANE_WIDTH
  const gap = target - player.x
  const step = LANE_RATE * dt
  player.x = Math.abs(gap) <= step ? target : player.x + Math.sign(gap) * step
  player.lane = laneAt(player.x)

  if (player.slideTime >= 0) {
    player.slideTime += dt
    if (player.slideTime >= SLIDE_TIME) player.slideTime = -1
  }

  if (!player.airborne) return
  player.airTime += dt
  if (player.airTime >= AIR_TIME) {
    player.airTime = 0
    player.airborne = false
    player.y = 0
    return
  }
  player.y = JUMP_V0 * player.airTime - 0.5 * GRAVITY * player.airTime * player.airTime
}
